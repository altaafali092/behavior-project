<?php

namespace App\Http\Controllers;

use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Carbon;
use Inertia\Inertia;
use Inertia\Response;
use Throwable;

class BehaviorDashboardController extends Controller
{
    private const FEATURE_META = [
        'avg_dwell_time' => ['label' => 'Avg Key Dwell Time', 'unit' => 'ms'],
        'std_dwell_time' => ['label' => 'Dwell Time Variance', 'unit' => 'ms'],
        'avg_flight_time' => ['label' => 'Avg Flight Time', 'unit' => 'ms'],
        'std_flight_time' => ['label' => 'Flight Time Variance', 'unit' => 'ms'],
        'backspace_rate' => ['label' => 'Backspace Rate', 'unit' => '%'],
        'avg_mouse_speed' => ['label' => 'Avg Mouse Speed', 'unit' => 'px/ms'],
        'mouse_straightness' => ['label' => 'Mouse Straightness', 'unit' => 'ratio'],
        'avg_scroll_speed' => ['label' => 'Avg Scroll Speed', 'unit' => 'px/ms'],
    ];

    public function index(Request $request): Response
    {
        $userId = $request->user()->id;
        $deviceFilter = in_array($request->query('device'), ['desktop', 'mobile'], true)
            ? (string) $request->query('device')
            : 'all';

        $driver = (string) config('behavior-auth.driver', 'php');
        $mlUrl = (string) config('behavior-auth.python_url', 'http://127.0.0.1:8001');
        $enrollmentTarget = (int) config('behavior-auth.enrollment_samples', 5);
        $riskThreshold = (float) config('behavior-auth.risk_threshold', 0.65);
        $featureKeys = config('behavior-auth.features', array_keys(self::FEATURE_META));

        // Fetch user's samples newest-first (aggregated in PHP so SQLite/MySQL/Postgres all behave identically)
        $allSamples = DB::table('behavior_samples')
            ->where('user_id', $userId)
            ->orderByDesc('id')
            ->limit(200)
            ->get()
            ->map(function ($row) {
                $decoded = json_decode((string) $row->features, true);

                return [
                    'id' => (int) $row->id,
                    'device_type' => (string) $row->device_type,
                    'features' => is_array($decoded) ? $decoded : [],
                    'risk_score' => $row->risk_score !== null ? round((float) $row->risk_score, 4) : null,
                    'decision' => (string) $row->decision,
                    'ip_address' => $row->ip_address ? (string) $row->ip_address : null,
                    'user_agent' => $row->user_agent ? (string) $row->user_agent : null,
                    'created_at' => Carbon::parse($row->created_at)->toIso8601String(),
                    'time_label' => Carbon::parse($row->created_at)->format('M d, H:i'),
                ];
            });

        // Enrollment progress is always tracked separately per device type
        $deviceEnrollment = [];
        foreach (['desktop', 'mobile'] as $type) {
            $trustedCount = $allSamples
                ->where('device_type', $type)
                ->whereIn('decision', ['enrollment', 'allow', 'verified'])
                ->count();

            $deviceEnrollment[$type] = [
                'device_type' => $type,
                'collected' => $trustedCount,
                'target' => $enrollmentTarget,
                'percent' => $enrollmentTarget > 0 ? min(100, (int) round(($trustedCount / $enrollmentTarget) * 100)) : 100,
                'is_enrolled' => $trustedCount >= $enrollmentTarget,
            ];
        }

        // Apply device filter for charts, stats, and tables
        $samples = $deviceFilter === 'all'
            ? $allSamples->values()
            : $allSamples->where('device_type', $deviceFilter)->values();

        // Stats (computed from filtered samples)
        $scored = $samples->whereNotNull('risk_score')->where('decision', '!=', 'enrollment');
        $stats = [
            'total_logins' => $samples->count(),
            'allowed_count' => $samples->where('decision', 'allow')->count(),
            'challenge_count' => $samples->where('decision', 'challenge')->count(),
            'verified_count' => $samples->where('decision', 'verified')->count(),
            'enrollment_count' => $samples->where('decision', 'enrollment')->count(),
            'avg_risk_score' => $scored->count() > 0 ? round((float) $scored->avg('risk_score'), 4) : 0.0,
        ];

        // Risk trend (chronological order for left-to-right chart)
        $riskTrend = $samples
            ->take(20)
            ->reverse()
            ->values()
            ->map(fn(array $s) => [
                'id' => $s['id'],
                'risk_score' => $s['risk_score'] ?? 0.0,
                'decision' => $s['decision'],
                'device_type' => $s['device_type'],
                'time_label' => $s['time_label'],
            ])
            ->all();

        // Keep feature comparison scoped to a single device so desktop mouse speed never mixes with mobile
        $comparisonDevice = $deviceFilter !== 'all'
            ? $deviceFilter
            : ($samples->first()['device_type'] ?? 'desktop');

        $comparisonPool = $allSamples->where('device_type', $comparisonDevice)->values();
        $trustedPool = $comparisonPool->whereIn('decision', ['enrollment', 'allow', 'verified'])->values();
        $latestSample = $comparisonPool->first();

        $featureComparison = [];
        foreach ($featureKeys as $key) {
            $meta = self::FEATURE_META[$key] ?? ['label' => $key, 'unit' => ''];
            $baselineValues = $trustedPool
                ->map(fn(array $s) => (float) ($s['features'][$key] ?? 0.0))
                ->all();

            $baselineAvg = count($baselineValues) > 0
                ? array_sum($baselineValues) / count($baselineValues)
                : 0.0;

            $latestValue = $latestSample !== null
                ? (float) ($latestSample['features'][$key] ?? 0.0)
                : 0.0;

            $deltaPercent = null;
            if (abs($baselineAvg) > 0.0001 && $latestSample !== null) {
                $deltaPercent = round((($latestValue - $baselineAvg) / $baselineAvg) * 100, 1);
            }

            $featureComparison[] = [
                'key' => $key,
                'label' => $meta['label'],
                'unit' => $meta['unit'],
                'baseline' => round($baselineAvg, 4),
                'latest' => round($latestValue, 4),
                'delta_percent' => $deltaPercent,
            ];
        }

        // Verification challenge logs
        $challengeQuery = DB::table('behavior_challenges')
            ->where('user_id', $userId)
            ->orderByDesc('id')
            ->limit(15);

        if ($deviceFilter !== 'all') {
            $challengeQuery->where('device_type', $deviceFilter);
        }

        $challenges = $challengeQuery->get()->map(function ($row) {
            $expiresAt = Carbon::parse($row->expires_at);
            $status = $row->verified_at !== null
                ? 'verified'
                : (now()->greaterThan($expiresAt) ? 'expired' : 'pending');

            return [
                'id' => (int) $row->id,
                'device_type' => (string) $row->device_type,
                'risk_score' => round((float) $row->risk_score, 4),
                'status' => $status,
                'expires_at' => $expiresAt->format('M d, H:i'),
                'verified_at' => $row->verified_at ? Carbon::parse($row->verified_at)->format('M d, H:i') : null,
                'created_at' => Carbon::parse($row->created_at)->format('M d, H:i'),
            ];
        })->all();

        $pendingChallenges = collect($challenges)->where('status', 'pending')->count();

        // Check Python ML health safely without blocking the page if it's down
        $mlOnline = false;
        if ($driver === 'python') {
            try {
                $response = Http::timeout(1)->get(rtrim($mlUrl, '/') . '/health');
                $mlOnline = $response->successful();
            } catch (Throwable) {
                $mlOnline = false;
            }
        }

        return Inertia::render('behavior-auth/dashboard', [
            'deviceFilter' => $deviceFilter,
            'comparisonDevice' => $comparisonDevice,
            'deviceEnrollment' => $deviceEnrollment,
            'stats' => array_merge($stats, ['pending_challenges' => $pendingChallenges]),
            'riskTrend' => $riskTrend,
            'featureComparison' => $featureComparison,
            'latestDecision' => $latestSample['decision'] ?? null,
            'recentSamples' => $samples->take(25)->all(),
            'challenges' => $challenges,
            'system' => [
                'driver' => $driver,
                'ml_online' => $mlOnline,
                'fallback_to_php' => (bool) config('behavior-auth.fallback_to_php', true),
                'risk_threshold' => $riskThreshold,
                'enrollment_samples' => $enrollmentTarget,
            ],
        ]);
    }

    public function reset(Request $request): RedirectResponse
    {
        $validated = $request->validate([
            'device' => ['required', 'in:all,desktop,mobile'],
        ]);

        $userId = $request->user()->id;
        $samplesQuery = DB::table('behavior_samples')->where('user_id', $userId);
        $challengesQuery = DB::table('behavior_challenges')->where('user_id', $userId);

        if ($validated['device'] !== 'all') {
            $samplesQuery->where('device_type', $validated['device']);
            $challengesQuery->where('device_type', $validated['device']);
        }

        $samplesQuery->delete();
        $challengesQuery->delete();

        return redirect()->route('behavior-auth.dashboard', $validated['device'] === 'all' ? [] : ['device' => $validated['device']]);
    }
}
