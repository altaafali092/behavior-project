<?php

namespace altaaf\BehaviorAuth\Drivers;

use altaaf\BehaviorAuth\Contracts\BehaviorScorer;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

class PythonMlDriver implements BehaviorScorer
{
    /** @param array<int, string> $featureKeys */
    public function __construct(
        private string $baseUrl,
        private int $timeout,
        private array $featureKeys,
        private ?BehaviorScorer $fallback = null
    ) {
        $this->baseUrl = rtrim($baseUrl, '/');
    }

    public function train(int|string $userId, string $deviceType, array $samples): bool
    {
        try {
            $response = Http::timeout($this->timeout)->post("{$this->baseUrl}/train", [
                'user_id' => (string) $userId,
                'device_type' => $deviceType,
                'samples' => array_map(fn (array $s) => $this->vectorize($s), $samples),
                // <-- Added here
                'sequences' => array_map(fn (array $s) => $s['_sequences'] ?? null, $samples),
            ]);

            if ($response->successful()) {
                return true;
            }

            Log::warning('BehaviorAuth Python /train failed', [
                'status' => $response->status(),
                'body' => $response->body(),
            ]);
        } catch (Throwable $e) {
            Log::warning('BehaviorAuth Python /train unreachable', ['error' => $e->getMessage()]);
        }

        return $this->fallback?->train($userId, $deviceType, $samples) ?? false;
    }

    public function score(
        int|string $userId,
        string $deviceType,
        array $features,
        array $historicalSamples = []
    ): float {
        try {
            $response = Http::timeout($this->timeout)->post("{$this->baseUrl}/score", [
                'user_id' => (string) $userId,
                'device_type' => $deviceType,
                'features' => $this->vectorize($features),
                // <-- Added here
                'sequences' => $features['_sequences'] ?? null,
            ]);

            if ($response->successful() && $response->json('risk_score') !== null) {
                // <-- Added here
                Log::info('BehaviorAuth score breakdown', $response->json());

                return round((float) $response->json('risk_score'), 4);
            }

            // If Python doesn't have a saved model yet (e.g., restarted server), train it once.
            if ($response->status() === 404 && count($historicalSamples) >= 2) {
                $this->train($userId, $deviceType, $historicalSamples);
            }

            Log::warning('BehaviorAuth Python /score failed', ['status' => $response->status()]);
        } catch (Throwable $e) {
            Log::warning('BehaviorAuth Python /score unreachable', ['error' => $e->getMessage()]);
        }

        return $this->fallback?->score($userId, $deviceType, $features, $historicalSamples) ?? 0.5;
    }

    /**
     * @param  array<string, float>  $sample
     * @return array<int, float>
     */
    private function vectorize(array $sample): array
    {
        return array_map(
            fn (string $key) => (float) ($sample[$key] ?? 0.0),
            $this->featureKeys
        );
    }
}