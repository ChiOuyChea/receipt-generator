<?php

namespace App\Actions\Payments;

use App\Actions\Agreements\AgreementActivity;
use App\Enums\Permission;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use Illuminate\Support\Facades\DB;

/**
 * Edit, delete (soft) and restore a payment. Each locks the agreement row, re-checks the rules,
 * logs before/after values, and updates the agreement's state (Paid ↔ Active).
 */
final class ChangePayment
{
    private const LOGGED = ['amount_cents', 'currency', 'amount_khr', 'khr_rate', 'paid_on', 'method', 'method_other', 'note'];

    /** @param  array<string, mixed>  $data  validated UpdatePaymentRequest data */
    public function update(User $user, AgreementPayment $payment, array $data): AgreementPayment
    {
        return $this->withLockedAgreement($payment, function (Agreement $agreement) use ($user, $payment, $data) {
            PaymentRules::assertCanChange($agreement);
            ConfirmPayment::assertMayChange($user, $payment);

            $before = $this->snapshot($payment);
            $amount = PaymentAmount::resolve($agreement, $data, credit: $payment->amount_cents);

            $method = $data['method'] ?? null;
            $payment->fill([
                ...$amount,
                'paid_on' => $data['paid_on'],
                'method' => $method,
                'method_other' => $method === 'other' ? ($data['method_other'] ?? null) : null,
                'note' => $data['note'] ?? null,
            ]);

            if (! $payment->isDirty()) {
                return $payment;
            }

            // The owner checked the old details, not these (decision 5), unless the owner says the
            // new ones are checked too.
            $clearsConfirmation = $payment->isConfirmed()
                && $payment->isDirty(AgreementPayment::CONFIRMED_FIELDS)
                && ! (($data['keep_confirmed'] ?? false) && $user->hasPermission(Permission::ConfirmPayments));
            if ($clearsConfirmation) {
                $payment->confirmed_at = null;
                $payment->confirmed_by = null;
            }

            $payment->updated_by = $user->id;
            $payment->save();

            $after = $this->snapshot($payment);
            $changes = [];
            foreach (self::LOGGED as $field) {
                if ($before[$field] !== $after[$field]) {
                    $changes[$field] = ['old' => $before[$field], 'new' => $after[$field]];
                }
            }

            AgreementActivity::log($agreement, $user, 'payment_updated', [
                'payment_id' => $payment->id,
                'changes' => $changes,
                ...($clearsConfirmation ? ['confirmation_cleared' => true] : []),
            ]);
            SyncAgreementBalance::handle($agreement, $user);

            return $payment;
        });
    }

    public function delete(User $user, AgreementPayment $payment): Agreement
    {
        return $this->withLockedAgreement($payment, function (Agreement $agreement) use ($user, $payment) {
            PaymentRules::assertCanChange($agreement);
            ConfirmPayment::assertMayChange($user, $payment);

            $payment->delete();

            AgreementActivity::log($agreement, $user, 'payment_deleted', [
                'payment_id' => $payment->id,
                'amount_cents' => $payment->amount_cents,
                'paid_on' => $payment->paid_on->toDateString(),
            ]);
            SyncAgreementBalance::handle($agreement, $user);

            return $agreement;
        });
    }

    /** Undo a delete, as long as it still fits within the remaining balance. */
    public function restore(User $user, AgreementPayment $payment): AgreementPayment
    {
        return $this->withLockedAgreement($payment, function (Agreement $agreement) use ($user, $payment) {
            if (! $payment->trashed()) {
                return $payment;
            }

            PaymentRules::assertCanChange($agreement);
            ConfirmPayment::assertMayChange($user, $payment);
            PaymentRules::assertWithinRemaining($agreement, $payment->amount_cents);

            $payment->restore();

            AgreementActivity::log($agreement, $user, 'payment_restored', [
                'payment_id' => $payment->id,
                'amount_cents' => $payment->amount_cents,
                'paid_on' => $payment->paid_on->toDateString(),
            ]);
            SyncAgreementBalance::handle($agreement, $user);

            return $payment;
        });
    }

    /**
     * @template T
     *
     * @param  callable(Agreement): T  $callback
     * @return T
     */
    private function withLockedAgreement(AgreementPayment $payment, callable $callback): mixed
    {
        return DB::transaction(function () use ($payment, $callback) {
            /** @var Agreement $agreement */
            $agreement = Agreement::query()->lockForUpdate()->findOrFail($payment->agreement_id);
            // The payment as it is now, locked: the owner may have confirmed it since it was loaded.
            AgreementPayment::withTrashed()->whereKey($payment->getKey())->lockForUpdate()->first();
            $payment->refresh();

            return $callback($agreement);
        });
    }

    /** @return array<string, mixed> */
    private function snapshot(AgreementPayment $payment): array
    {
        return [
            'amount_cents' => $payment->amount_cents,
            'currency' => $payment->currency,
            'amount_khr' => $payment->amount_khr,
            'khr_rate' => $payment->khr_rate,
            'paid_on' => $payment->paid_on?->toDateString(),
            'method' => $payment->method,
            'method_other' => $payment->method_other,
            'note' => $payment->note,
        ];
    }
}
