<?php

namespace altaaf\BehaviorAuth\Services;

use altaaf\BehaviorAuth\Contracts\BehaviorScorer;
use altaaf\BehaviorAuth\Notifications\VerifySuspiciousLogin;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\Str;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

class BehaviorAuthManager
{
    public function __construct(private BehaviorScorer $scorer) {}

    /**
     * @param  array<string, mixed>  $payload
     * @return array{status: string, phase: string, score: float, samples_collected?: int}
     */
    public function evaluate(Authenticatable $user, array $payload, bool $remember = false): array
    {
        $userId = $user->getAuthIdentifier();
        $deviceType = $this->sanitizeDeviceType($payload['device_type'] ?? 'desktop');
        $features = $this->sanitizeFeatures($payload['features'] ?? []);
        // $hasHumanTyping = $this->hasHumanTyping($features);

        $features = $this->sanitizeSample($payload);
        $passwordPasted = (bool) ($payload['password_pasted'] ?? false);
        $hasHumanTyping = $this->hasHumanTyping($features) && ! $passwordPasted;

        $trusted = $this->getTrustedSamples($userId, $deviceType);
        $trustedCount = count($trusted);
        $enrollmentTarget = (int) config('behavior-auth.enrollment_samples', 5);


        // Phase 1: Enrollment — collect real typing baseline without saving autofill/zero bursts
        if ($trustedCount < $enrollmentTarget) {
            if (! $hasHumanTyping) {
                return [
                    'status' => 'allow', // Change to issueChallenge() to block autofill during enrollment too
                    'phase' => 'enrollment',
                    'score' => 0.0,
                    'samples_collected' => $trustedCount,
                ];
            }

            $this->storeSample($userId, $deviceType, $features, 0.0, 'enrollment');
            $trusted[] = $features;

            if (count($trusted) >= $enrollmentTarget) {
                $this->scorer->train($userId, $deviceType, $trusted);
            }

            return [
                'status' => 'allow',
                'phase' => 'enrollment',
                'score' => 0.0,
                'samples_collected' => count($trusted),
            ];
        }

        // Phase 2: Flag missing or synthetic (autofill/paste) keystrokes immediately
        $baselineHasTyping = count(array_filter(
            $trusted,
            fn(array $s) => $this->hasHumanTyping($s)
        )) > 0;

        if ($baselineHasTyping && ! $hasHumanTyping) {
            $this->storeSample($userId, $deviceType, $features, 1.0, 'challenge');
            $this->issueChallenge($user, $deviceType, $features, 1.0, $remember);

            return [
                'status' => 'challenge',
                'phase' => 'active',
                'score' => 1.0,
            ];
        }

        // Phase 3: Active ML risk check
        $score = $this->scorer->score($userId, $deviceType, $features, $trusted);
        $threshold = (float) config('behavior-auth.risk_threshold', 0.65);

        if ($score >= $threshold) {
            $this->storeSample($userId, $deviceType, $features, $score, 'challenge');
            $this->issueChallenge($user, $deviceType, $features, $score, $remember);

            return [
                'status' => 'challenge',
                'phase' => 'active',
                'score' => $score,
            ];
        }

        $this->storeSample($userId, $deviceType, $features, $score, 'allow');

        // Adapt model gradually as legitimate behavior evolves over time
        $retrainEvery = max(1, (int) config('behavior-auth.retrain_every', 5));
        if (($trustedCount + 1) % $retrainEvery === 0) {
            $trusted[] = $features;
            $this->scorer->train($userId, $deviceType, $trusted);
        }

        return [
            'status' => 'allow',
            'phase' => 'active',
            'score' => $score,
        ];
    }

    /**
     * Validate a clicked email verification link, learn valid typing behavior, and return login info.
     *
     * @return array{user_id: int|string, remember: bool}
     */
    public function verifyChallenge(int $challengeId, string $plainToken): array
    {
        $challenge = DB::table('behavior_challenges')->where('id', $challengeId)->first();

        if (! $challenge || $challenge->verified_at !== null || now()->greaterThan($challenge->expires_at)) {
            throw new AccessDeniedHttpException('This verification link is invalid or has expired.');
        }

        if (! hash_equals($challenge->token_hash, hash('sha256', $plainToken))) {
            throw new AccessDeniedHttpException('Invalid verification token.');
        }

        DB::table('behavior_challenges')
            ->where('id', $challenge->id)
            ->update(['verified_at' => now(), 'updated_at' => now()]);

        $features = $this->sanitizeFeatures(json_decode($challenge->features, true) ?? []);

        // Only retrain on real human keystrokes so verified autofill/paste logins don't poison the model
        if ($this->hasHumanTyping($features)) {
            $this->storeSample($challenge->user_id, $challenge->device_type, $features, (float) $challenge->risk_score, 'verified');

            $trusted = $this->getTrustedSamples($challenge->user_id, $challenge->device_type);
            $this->scorer->train($challenge->user_id, $challenge->device_type, $trusted);
        } else {
            $this->storeSample($challenge->user_id, $challenge->device_type, $features, (float) $challenge->risk_score, 'verified_untrained');
        }

        return [
            'user_id' => $challenge->user_id,
            'remember' => (bool) $challenge->remember,
        ];
    }

    private function issueChallenge(
        Authenticatable $user,
        string $deviceType,
        array $features,
        float $score,
        bool $remember
    ): void {
        $plainToken = Str::random(64);
        $ttl = (int) config('behavior-auth.verify_link_ttl_minutes', 15);

        $challengeId = DB::table('behavior_challenges')->insertGetId([
            'user_id' => $user->getAuthIdentifier(),
            'token_hash' => hash('sha256', $plainToken),
            'device_type' => $deviceType,
            'features' => json_encode($features),
            'risk_score' => $score,
            'remember' => $remember,
            'expires_at' => now()->addMinutes($ttl),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $signedUrl = URL::temporarySignedRoute(
            'behavior-auth.verify',
            now()->addMinutes($ttl),
            ['challenge' => $challengeId, 'token' => $plainToken]
        );

        if (method_exists($user, 'notify')) {
            $user->notify(new VerifySuspiciousLogin($signedUrl, $deviceType, $score, $ttl));
        }
    }

    /**
     * @return array<int, array<string, float>>
     */
    private function getTrustedSamples(int|string $userId, string $deviceType): array
    {
        $rows = DB::table('behavior_samples')
            ->where('user_id', $userId)
            ->where('device_type', $deviceType)
            ->whereIn('decision', ['enrollment', 'allow', 'verified'])
            ->orderByDesc('id')
            ->limit(100)
            ->get(['features']);

        return $rows
            ->map(fn($row) => $this->sanitizeFeatures(json_decode($row->features, true) ?? []))
            ->all();
    }

    private function storeSample(
        int|string $userId,
        string $deviceType,
        array $features,
        float $score,
        string $decision
    ): void {
        DB::table('behavior_samples')->insert([
            'user_id' => $userId,
            'device_type' => $deviceType,
            'features' => json_encode($features),
            'risk_score' => $score,
            'decision' => $decision,
            'ip_address' => request()?->ip(),
            'user_agent' => Str::limit((string) request()?->userAgent(), 500, ''),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    /** @param array<string, float> $features */
    // private function hasHumanTyping(array $features): bool
    // {
    //     return ($features['avg_dwell_time'] ?? 0.0) >= 15.0
    //         && ($features['avg_flight_time'] ?? 0.0) >= 5.0;
    // }
    private function hasHumanTyping(array $features): bool
    {
        $dwellOk = ($features['avg_dwell_time'] ?? 0.0) >= 15.0;
        $transitionOk = ($features['avg_flight_time'] ?? 0.0) >= 5.0
            || ($features['rollover_rate'] ?? 0.0) > 0.0;

        return $dwellOk && $transitionOk;
    }

    /** @param array<string, mixed> $payload */
    private function sanitizeSample(array $payload): array
    {
        $clean = $this->sanitizeFeatures($payload['features'] ?? []);
        $rawSeq = $payload['sequences'] ?? [];
        $seq = [];

        foreach (['pwd_hold', 'pwd_dd', 'pwd_ud'] as $key) {
            if (! isset($rawSeq[$key]) || ! is_array($rawSeq[$key])) {
                continue;
            }
            $values = array_slice($rawSeq[$key], 0, 128);
            $seq[$key] = array_values(array_map(
                fn($v) => is_numeric($v) && is_finite((float) $v) ? (float) $v : 0.0,
                $values
            ));
        }

        if (! empty($seq['pwd_hold'])) {
            $clean['_sequences'] = $seq;
        }

        return $clean;
    }




    
    /** @return array<string, float> */
    private function sanitizeFeatures(array $raw): array
    {
        $clean = [];
        foreach (config('behavior-auth.features', []) as $key) {
            $value = $raw[$key] ?? 0.0;
            $clean[$key] = is_numeric($value) && is_finite((float) $value) ? (float) $value : 0.0;
        }

        return $clean;
    }

    private function sanitizeDeviceType(mixed $value): string
    {
        return in_array($value, ['desktop', 'mobile'], true) ? $value : 'desktop';
    }
}
