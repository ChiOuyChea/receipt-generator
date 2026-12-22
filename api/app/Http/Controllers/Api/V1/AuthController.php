<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\LoginRequest;
use App\Http\Resources\MeResource;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    /**
     * Cookie-session sign-in for the SPA (call GET /sanctum/csrf-cookie first).
     */
    public function login(LoginRequest $request): MeResource
    {
        // Only requests from the app's own origin get a session (Sanctum stateful domains).
        abort_unless($request->hasSession(), Response::HTTP_BAD_REQUEST, 'Sign in from the app.');

        $user = User::query()->where('username', Str::lower(trim((string) $request->validated('username'))))->first();

        if (! $user || ! Hash::check((string) $request->validated('password'), $user->password)) {
            throw ValidationException::withMessages(['username' => __('auth.failed')]);
        }

        if (! $user->is_active) {
            throw ValidationException::withMessages(['username' => __('auth.deactivated')]);
        }

        Auth::guard('web')->login($user, $request->boolean('remember'));
        $request->session()->regenerate();

        $user->forceFill(['last_login_at' => now()])->save();

        return new MeResource($user);
    }

    public function logout(Request $request): Response
    {
        Auth::guard('web')->logout();

        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->noContent();
    }
}
