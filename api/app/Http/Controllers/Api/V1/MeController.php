<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Auth\UpdatePasswordRequest;
use App\Http\Resources\MeResource;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class MeController extends Controller
{
    public function show(Request $request): MeResource
    {
        return new MeResource($request->user());
    }

    /**
     * Changes the password, signs out every other device, and keeps this one signed in.
     */
    public function updatePassword(UpdatePasswordRequest $request): MeResource
    {
        $user = $request->user();
        $user->password = (string) $request->validated('password');
        $user->save();

        if (! $request->hasSession()) {
            $user->signOutEverywhere();

            return new MeResource($user);
        }

        $guard = Auth::guard('web');
        $remember = $request->hasCookie($guard->getRecallerName());

        $user->signOutEverywhere(exceptSessionId: $request->session()->getId());
        $guard->login($user, $remember);
        $request->session()->regenerate(destroy: true);

        return new MeResource($user->refresh());
    }
}
