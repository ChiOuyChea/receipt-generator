<?php

namespace App\Support;

use App\Http\Controllers\Api\V1\PublicAgreementController;
use App\Models\Agreement;

/**
 * The letter sent when the buyer cancels (plan-for-review): its values are frozen in the
 * "buyer_cancelled" activity entry when the cancellation is saved, so the letter never changes
 * afterwards. The wording itself lives in the app (CANCELLATION_TEXT), version 1.
 */
final class CancellationLetter
{
    public const VERSION = 1;

    public const EVENT = 'buyer_cancelled';

    /**
     * What the letter prints, as of now.
     *
     * @return array{version: int, number: string, buyer_name: string, buyer_phone: string, model: string, total_price_cents: int, total_paid_cents: int, requested_on: string}
     */
    public static function snapshot(Agreement $agreement, string $requestedOn): array
    {
        return [
            'version' => self::VERSION,
            'number' => (string) $agreement->number,
            'buyer_name' => $agreement->buyer_name ?? '',
            'buyer_phone' => $agreement->buyer_phone ?? '',
            'model' => $agreement->model ?? '',
            'total_price_cents' => (int) $agreement->total_price_cents,
            'total_paid_cents' => $agreement->totalPaidCents(),
            'requested_on' => $requestedOn,
        ];
    }

    /**
     * The letter of a buyer-cancelled agreement (null otherwise). For the team it says who
     * recorded it; for the buyer's page the phone is partly hidden and no staff name is given,
     * as everywhere on that page.
     *
     * @return array<string, mixed>|null
     */
    public static function present(Agreement $agreement, bool $forBuyer = false): ?array
    {
        if (! $agreement->isBuyerCancelled()) {
            return null;
        }

        $agreement->loadMissing('buyerCancellation.causer');
        $activity = $agreement->buyerCancellation;
        $letter = $activity?->properties?->get('letter');
        if (! $activity || ! is_array($letter)) {
            return null;
        }

        $phone = (string) ($letter['buyer_phone'] ?? '');

        return [
            ...$letter,
            'buyer_phone' => $forBuyer ? PublicAgreementController::maskPhone($phone) : $phone,
            'recorded_by' => $forBuyer ? null : $activity->causer?->name,
            'recorded_at' => $activity->created_at?->toIso8601String(),
        ];
    }
}
