<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Spatie\Activitylog\Models\Activity;

/** @mixin Activity */
class ActivityResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'event' => $this->event,
            'properties' => $this->properties?->toArray() ?? [],
            'causer' => $this->causer ? ['id' => $this->causer->id, 'name' => $this->causer->name] : null,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
