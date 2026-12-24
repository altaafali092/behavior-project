<?php

use altaaf\BehaviorAuth\Http\Controllers\VerifyChallengeController;
use App\Http\Controllers\BehaviorDashboardController;
use Illuminate\Support\Facades\Route;

Route::middleware(['web'])
    ->prefix(config('behavior-auth.route_prefix', 'behavior-auth'))
    ->group(function () {
        Route::get('/verify/{challenge}', VerifyChallengeController::class)
            ->name('behavior-auth.verify');
    });
// Route::middleware(['auth', 'verified'])->group(function () {
//     Route::get('/behavior-auth/dashboard', [BehaviorDashboardController::class, 'index'])
//         ->name('behavior-auth.dashboard');

//     Route::delete('/behavior-auth/dashboard/reset', [BehaviorDashboardController::class, 'reset'])
//         ->name('behavior-auth.reset');
// });
