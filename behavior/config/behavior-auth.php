<?php

return [
    // 'php' (zero-dependency fallback) or 'python' (FastAPI IsolationForest)
    'driver' => env('BEHAVIOR_AUTH_DRIVER', 'python'),

    // Number of initial logins recorded purely to build the user's baseline
    'enrollment_samples' => env('BEHAVIOR_AUTH_ENROLLMENT_SAMPLES', 5),

    // Score from 0.0 (normal) to 1.0 (anomalous); >= threshold triggers email verification
    'risk_threshold' => env('BEHAVIOR_AUTH_RISK_THRESHOLD', 0.65),

    // Retrain ML model every N accepted logins so it adapts as behavior evolves
    'retrain_every' => 5,

    // Python FastAPI service settings
    'python_url' => env('BEHAVIOR_ML_URL', 'http://127.0.0.1:8001'),
    'python_timeout' => 3,
    'fallback_to_php' => true,

    // Email verification link settings
    'verify_link_ttl_minutes' => 15,
    'route_prefix' => 'behavior-auth',
    'post_verify_redirect' => '/dashboard',

    // Ordered feature keys sent across JS, PHP, and Python
    'features' => [
        'avg_dwell_time',
        'std_dwell_time',
        'avg_flight_time',
        'std_flight_time',
        'backspace_rate',
        'avg_mouse_speed',
        'mouse_straightness',
        'avg_scroll_speed',
    ],
];