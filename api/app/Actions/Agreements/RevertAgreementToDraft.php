<?php

namespace App\Actions\Agreements;

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Active → Draft, only while there are no payments (plan §3.1). Used to fix a mistake right
 * after approving; once money has been paid the terms stay locked.
 */
final class RevertAgreementToDraft
{
    public function handle(User $user, Agreement $agreement): Agreement
    {
        return DB::transaction(function () use ($user, $agreement) {
            /** @var Agreement $locked */
            $locked = Agreement::query()->lockForUpdate()->findOrFail($agreement->getKey());

            if ($locked->status !== AgreementStatus::Active) {
                throw ValidationException::withMessages(['status' => __('agreements.not_active')]);
            }

            if (self::hasPayments($locked)) {
                throw ValidationException::withMessages(['status' => __('agreements.has_payments')]);
            }

            $previousApproval = $locked->approved_on?->toDateString();
            $locked->status = AgreementStatus::Draft;
            $locked->approved_on = null;
            $locked->approved_by = null;
            $locked->updated_by = $user->id;
            $locked->lock_version++;
            $locked->save();

            AgreementActivity::log($locked, $user, 'reverted', ['previous_approved_on' => $previousApproval]);

            return $locked;
        });
    }

    /** Deleted payments don't count: they're out of the balance and can't be restored on a draft. */
    public static function hasPayments(Agreement $agreement): bool
    {
        return $agreement->paymentCount() > 0;
    }
}
