<?php

namespace App\Http\Resources;

use App\Models\Agreement;
use Illuminate\Http\Request;
use Spatie\Activitylog\Models\Activity;

/**
 * One entry of the Today timeline (Phase 8): an agreement's activity entry, as on its Activity
 * tab, plus which agreement it is about (also when that agreement is now in Trash) and its batch,
 * so a "Confirm all" can be shown as one line.
 *
 * @mixin Activity
 */
class DayEventResource extends ActivityResource
{
    public function __construct($resource, private ?Agreement $agreement = null)
    {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            ...parent::toArray($request),
            'batch_uuid' => $this->batch_uuid,
            'agreement' => $this->agreement ? [
                'id' => $this->agreement->id,
                'number' => $this->agreement->number,
                'title' => $this->agreement->title ?? '',
                'model' => $this->agreement->model ?? '',
                'buyer_name' => $this->agreement->buyer_name ?? '',
                'deleted' => $this->agreement->trashed(),
            ] : null,
        ];
    }
}
