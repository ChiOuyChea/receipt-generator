<?php

namespace App\Actions\Payments;

use App\Actions\Agreements\AgreementActivity;
use App\Enums\Permission;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Records a payment (plan §3.4). The agreement row is locked while writing, so two staff paying at
 * the same moment can't take the total above the price. The app sends its own payment id, so a
 * retried request returns the payment already recorded.
 */
final class RecordPayment
{
    /**
     * @param  array{id: string, amount: mixed, paid_on: string, method?: ?string, method_other?: ?string, note?: ?string, confirmed?: bool}  $data
     * @return array{0: AgreementPayment, 1: bool} the payment and whether it was created now
     */
    public function handle(User $user, Agreement $agreement, array $data): array
    {
        return DB::transaction(function () use ($user, $agreement, $data) {
            /** @var Agreement $locked */
            $locked = Agreement::query()->lockForUpdate()->findOrFail($agreement->getKey());

            if ($existing = AgreementPayment::withTrashed()->find($data['id'])) {
                if ($existing->agreement_id !== $locked->id) {
                    throw ValidationException::withMessages(['id' => __('payments.id_taken')]);
                }

                return [$existing, false];
            }

            PaymentRules::assertCanAdd($locked);
            $amount = PaymentAmount::resolve($locked, $data);

            $payment = new AgreementPayment([
                ...$amount,
                'paid_on' => $data['paid_on'],
                'method' => $data['method'] ?? null,
                'method_other' => ($data['method'] ?? null) === 'other' ? ($data['method_other'] ?? null) : null,
                'note' => $data['note'] ?? null,
            ]);
            $payment->id = $data['id'];
            $payment->agreement_id = $locked->id;
            $payment->created_by = $user->id;
            $payment->updated_by = $user->id;
            // "I've checked the money" (Phase 8): only the owner can record a payment as confirmed.
            $confirmed = (bool) ($data['confirmed'] ?? false) && $user->hasPermission(Permission::ConfirmPayments);
            if ($confirmed) {
                $payment->confirmed_at = now();
                $payment->confirmed_by = $user->id;
            }
            $payment->save();

            AgreementActivity::log($locked, $user, 'payment_recorded', [
                'payment_id' => $payment->id,
                'amount_cents' => $payment->amount_cents,
                'paid_on' => $payment->paid_on->toDateString(),
                'method' => $payment->method,
                'currency' => $payment->currency,
                'amount_khr' => $payment->amount_khr,
                'khr_rate' => $payment->khr_rate,
                ...($confirmed ? ['confirmed' => true] : []),
            ]);

            SyncAgreementBalance::handle($locked, $user);

            return [$payment, true];
        });
    }
}
