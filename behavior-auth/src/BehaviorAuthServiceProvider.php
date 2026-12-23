<?php

namespace altaaf\BehaviorAuth;

use Illuminate\Support\ServiceProvider;
use altaaf\BehaviorAuth\Contracts\BehaviorScorer;
use altaaf\BehaviorAuth\Drivers\PhpStatisticalDriver;
use altaaf\BehaviorAuth\Drivers\PythonMlDriver;
use altaaf\BehaviorAuth\Services\BehaviorAuthManager;

class BehaviorAuthServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->mergeConfigFrom(__DIR__ . '/../config/behavior-auth.php', 'behavior-auth');

        $this->app->singleton(BehaviorScorer::class, function () {
            $features = config('behavior-auth.features', []);
            $phpDriver = new PhpStatisticalDriver($features);

            if (config('behavior-auth.driver') === 'python') {
                return new PythonMlDriver(
                    baseUrl: (string) config('behavior-auth.python_url'),
                    timeout: (int) config('behavior-auth.python_timeout', 3),
                    featureKeys: $features,
                    fallback: config('behavior-auth.fallback_to_php', true) ? $phpDriver : null,
                );
            }

            return $phpDriver;
        });

        $this->app->singleton(BehaviorAuthManager::class, function ($app) {
            return new BehaviorAuthManager($app->make(BehaviorScorer::class));
        });
    }

    public function boot(): void
    {
        $this->loadMigrationsFrom(__DIR__ . '/../database/migrations');
        $this->loadRoutesFrom(__DIR__ . '/../routes/web.php');

        if ($this->app->runningInConsole()) {
            $this->publishes([
                __DIR__ . '/../config/behavior-auth.php' => config_path('behavior-auth.php'),
            ], 'behavior-auth-config');

            $this->publishes([
                __DIR__ . '/../resources/js' => resource_path('js/vendor/behavior-auth'),
            ], 'behavior-auth-js');
        }
    }
}