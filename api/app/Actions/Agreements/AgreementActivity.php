<?php

namespace App\Actions\Agreements;

use App\Models\Agreement;
use App\Models\User;
use App\Support\PaymentSchedule;

/**
 * Writes the agreement's timeline (plan §5.4 Activity tab) via spatie/laravel-activitylog.
 */
final class AgreementActivity
{
    /** @param  array<string, mixed>  $properties */
    public static function log(Agreement $agreement, ?User $user, string $event, array $properties = []): void
    {
        activity('agreements')
            ->performedOn($agreement)
            ->causedBy($user)
            ->event($event)
            ->withProperties($properties)
            ->log($event);
    }

    /**
     * Before/after values of the content fields that changed, for an "updated" entry. The payment
     * schedule is one change ("payment_schedule": {every, unit} or null), not two.
     *
     * @param  array<string, mixed>  $before
     * @return array<string, array{old: mixed, new: mixed}>
     */
    public static function changes(array $before, Agreement $after): array
    {
        $changes = [];
        foreach (Agreement::CONTENT_FIELDS as $field) {
            if (in_array($field, ['title_is_custom', 'payment_every', 'payment_unit'], true)) {
                continue;
            }
            $old = $before[$field] ?? null;
            $new = $after->getAttribute($field);
            if ($old !== $new) {
                $changes[$field] = ['old' => $old, 'new' => $new];
            }
        }

        $old = PaymentSchedule::of($before['payment_every'] ?? null, $before['payment_unit'] ?? null);
        $new = PaymentSchedule::of($after->payment_every, $after->payment_unit);
        if ($old !== $new) {
            $changes['payment_schedule'] = ['old' => $old, 'new' => $new];
        }

        return $changes;
    }
}
