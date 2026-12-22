<?php

namespace App\Http\Resources;

use App\Models\AgreementPayment;
use Illuminate\Http\Request;

/**
 * A payment outside its agreement's page (Phase 8: the Today screen and the to-confirm queue):
 * the usual payment fields plus which agreement it belongs to, and whether it was back-dated
 * (paid on another day than the one it was recorded on).
 *
 * @mixin AgreementPayment
 */
class DayPaymentResource extends PaymentResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $agreement = $this->agreement;
        $recordedOn = $this->created_at?->toDateString();

        return [
            ...parent::toArray($request),
            'recorded_on' => $recordedOn,
            'back_dated' => $recordedOn !== null && $this->paid_on?->toDateString() !== $recordedOn,
            'agreement' => $agreement ? [
                'id' => $agreement->id,
                'number' => $agreement->number,
                'status' => $agreement->status->value,
                'title' => $agreement->title ?? '',
                'model' => $agreement->model ?? '',
                'buyer_name' => $agreement->buyer_name ?? '',
                'buyer_phone' => $agreement->buyer_phone ?? '',
                'total_price_cents' => $agreement->total_price_cents,
            ] : null,
        ];
    }
}
