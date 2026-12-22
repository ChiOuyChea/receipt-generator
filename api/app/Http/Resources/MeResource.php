<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;

/**
 * The signed-in user plus the owner-only permissions they hold, so the SPA can hide
 * actions they can't take.
 */
class MeResource extends UserResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            ...parent::toArray($request),
            'permissions' => $this->permissionNames(),
        ];
    }
}
