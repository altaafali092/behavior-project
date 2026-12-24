<?php

namespace altaaf\BehaviorAuth\Http\Controllers;

use altaaf\BehaviorAuth\Services\BehaviorAuthManager;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

class VerifyChallengeController extends Controller
{
    public function __invoke(
        Request $request,
        int $challenge,
        BehaviorAuthManager $manager
    ): RedirectResponse {
        // Cryptographically verify URL signature + expiry
        if (! $request->hasValidSignature()) {
            return redirect('/login')->withErrors([
                'email' => 'This verification link is invalid or has expired. Please log in again.',
            ]);
        }

        try {
            $result = $manager->verifyChallenge(
                $challenge,
                (string) $request->query('token', '')
            );
        } catch (AccessDeniedHttpException $e) {
            return redirect('/login')->withErrors([
                'email' => $e->getMessage(),
            ]);
        }

        $userModel = config('auth.providers.users.model');
        $user = $userModel::findOrFail($result['user_id']);

        Auth::login($user, $result['remember']);
        $request->session()->regenerate();

        return redirect()->intended(config('behavior-auth.post_verify_redirect', '/dashboard'));
    }
}