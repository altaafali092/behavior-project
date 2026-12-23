<?php

namespace altaaf\BehaviorAuth\Http\Controllers;

use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Auth;
use altaaf\BehaviorAuth\Services\BehaviorAuthManager;

class VerifyChallengeController extends Controller
{
    public function __invoke(Request $request, int $challenge, BehaviorAuthManager $manager): RedirectResponse
    {
        $result = $manager->verifyChallenge($challenge, (string) $request->query('token', ''));

        $userModel = config('auth.providers.users.model');
        $user = $userModel::findOrFail($result['user_id']);

        Auth::login($user, $result['remember']);
        $request->session()->regenerate();

        return redirect()->intended(config('behavior-auth.post_verify_redirect', '/dashboard'));
    }
}