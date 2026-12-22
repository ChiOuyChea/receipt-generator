<?php

namespace App\Enums;

enum AgreementStatus: string
{
    case Draft = 'draft';
    case Active = 'active';
    case Paid = 'paid';
    case Terminated = 'terminated';
    case Refunded = 'refunded';
    case Cancelled = 'cancelled';
    // Clause 5 model swap (Phase 6): replaced by a new agreement for another model.
    case Swapped = 'swapped';

    public function isClosed(): bool
    {
        return in_array($this, [self::Terminated, self::Refunded, self::Cancelled, self::Swapped], true);
    }

    /**
     * Fields that may still change in this state (plan §3.2): everything while a draft; after
     * approval only the phone numbers (corrections) and the internal note. The payment schedule
     * (team only, never printed) stays editable while payments are still expected.
     *
     * @return list<string>
     */
    public function editableFields(): array
    {
        return match ($this) {
            self::Draft => [
                'title', 'title_is_custom', 'model', 'total_price', 'buyer_name', 'buyer_phone',
                'seller_name', 'seller_phone', 'delivery_days', 'internal_note', 'payment_every', 'payment_unit',
            ],
            self::Active => ['buyer_phone', 'seller_phone', 'internal_note', 'payment_every', 'payment_unit'],
            self::Paid => ['buyer_phone', 'seller_phone', 'internal_note'],
            default => ['internal_note'],
        };
    }

    /**
     * The list tabs: All · Draft · Active · Paid · Closed.
     *
     * @return list<string>
     */
    public static function forGroup(string $group): array
    {
        return match ($group) {
            'draft' => [self::Draft->value],
            'active' => [self::Active->value],
            'paid' => [self::Paid->value],
            'closed' => [self::Terminated->value, self::Refunded->value, self::Cancelled->value, self::Swapped->value],
            default => array_map(fn (self $status) => $status->value, self::cases()),
        };
    }
}
