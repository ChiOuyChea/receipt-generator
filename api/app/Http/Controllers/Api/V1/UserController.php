<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Users\ResetPasswordRequest;
use App\Http\Requests\Users\StoreUserRequest;
use App\Http\Requests\Users\UpdateUserRequest;
use App\Http\Resources\UserResource;
use App\Models\User;
use App\Support\Sql;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/**
 * Team management (owner only, see routes).
 */
class UserController extends Controller
{
    public function index(): AnonymousResourceCollection
    {
        $users = User::query()
            ->orderByRaw("CASE WHEN role = 'owner' THEN 0 ELSE 1 END")
            ->orderByDesc('is_active')
            ->orderByRaw(Sql::alphabetical('name'))
            ->get();

        return UserResource::collection($users);
    }

    public function store(StoreUserRequest $request): JsonResponse
    {
        $user = User::query()->create([...$request->validated(), 'is_active' => true]);

        return (new UserResource($user))->response()->setStatusCode(201);
    }

    /**
     * Deactivating doesn't wipe the user's sessions: their very next request is rejected by the
     * `active` middleware, which ends the session and tells them the account was deactivated.
     */
    public function update(UpdateUserRequest $request, User $user): UserResource
    {
        $user->fill($request->validated())->save();

        return new UserResource($user);
    }

    public function resetPassword(ResetPasswordRequest $request, User $user): UserResource
    {
        $user->password = (string) $request->validated('password');
        $user->save();
        $user->signOutEverywhere();

        return new UserResource($user);
    }
}
