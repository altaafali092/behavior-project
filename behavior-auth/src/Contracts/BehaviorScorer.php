<?php

namespace altaaf\BehaviorAuth\Contracts;

interface BehaviorScorer
{
    /**
     * Train or update the user's behavioral baseline.
     *
     * @param  array<int, array<string, float>>  $samples
     */
    public function train(int|string $userId, string $deviceType, array $samples): bool;

    /**
     * Return an anomaly score between 0.0 (normal) and 1.0 (highly suspicious).
     *
     * @param  array<string, float>  $features
     * @param  array<int, array<string, float>>  $historicalSamples
     */
    public function score(
        int|string $userId,
        string $deviceType,
        array $features,
        array $historicalSamples = []
    ): float;
}