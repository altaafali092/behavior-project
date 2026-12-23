<?php

namespace altaaf\BehaviorAuth\Drivers;

use altaaf\BehaviorAuth\Contracts\BehaviorScorer;

class PhpStatisticalDriver implements BehaviorScorer
{
    /**
     * Minimum std-dev floors prevent tiny variations from exploding z-scores.
     */
    private const MIN_STD = [
        'avg_dwell_time' => 15.0,
        'std_dwell_time' => 10.0,
        'avg_flight_time' => 30.0,
        'std_flight_time' => 20.0,
        'backspace_rate' => 0.05,
        'avg_mouse_speed' => 0.20,
        'mouse_straightness' => 0.10,
        'avg_scroll_speed' => 0.20,
    ];

    /** @param array<int, string> $featureKeys */
    public function __construct(private array $featureKeys)
    {
    }

    public function train(int|string $userId, string $deviceType, array $samples): bool
    {
        // Pure statistical driver computes baselines on the fly from historicalSamples.
        return true;
    }

    public function score(
        int|string $userId,
        string $deviceType,
        array $features,
        array $historicalSamples = []
    ): float {
        $count = count($historicalSamples);
        if ($count < 2) {
            return 0.0;
        }

        $zTotal = 0.0;
        $used = 0;

        foreach ($this->featureKeys as $key) {
            $values = array_map(fn (array $s) => (float) ($s[$key] ?? 0.0), $historicalSamples);
            $mean = array_sum($values) / $count;

            $variance = 0.0;
            foreach ($values as $v) {
                $variance += ($v - $mean) ** 2;
            }
            $std = sqrt($variance / ($count - 1));
            $effectiveStd = max($std, self::MIN_STD[$key] ?? 0.1);

            $z = abs(((float) ($features[$key] ?? 0.0)) - $mean) / $effectiveStd;
            $zTotal += min($z, 6.0); // cap outliers so one quirk doesn't dominate
            $used++;
        }

        $meanZ = $used > 0 ? $zTotal / $used : 0.0;

        // Smooth sigmoid: z ~ 0.8 => 0.15 (safe), z ~ 2.5 => 0.50, z ~ 3.5 => 0.73 (challenge)
        return round(1.0 / (1.0 + exp(-($meanZ - 2.5))), 4);
    }
}