<?php

namespace App\Support;

use App\Enums\AgreementStatus;
use App\Enums\Permission;
use App\Http\Resources\PaymentResource;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;

/**
 * Payments of one agreement as the app shows them: date order, with "#N" and the balance after
 * each, and what may still be changed. Every payment change returns the whole list, so a
 * back-dated payment renumbers the others in the same response.
 */
final class PaymentPayload
{
    private const RELATIONS = ['creator', 'editor', 'confirmer', 'slips'];

    /** @return list<PaymentResource> */
    public static function list(Agreement $agreement): array
    {
        $payments = $agreement->payments()->with(self::RELATIONS)->get();
        $ledger = PaymentLedger::for($payments, (int) $agreement->total_price_cents);
        $can = self::can($agreement);
        $user = auth()->user();

        return $payments
            ->sortBy(fn (AgreementPayment $p) => $ledger[$p->id]['number'])
            ->values()
            ->map(fn (AgreementPayment $p) => new PaymentResource($p, $ledger[$p->id], self::paymentCan($agreement, $p, $user, $can)))
            ->all();
    }

    /** One payment with its current ledger position (null position once it's deleted). */
    public static function one(Agreement $agreement, AgreementPayment $payment): PaymentResource
    {
        $payments = $agreement->payments()->get(['id', 'paid_on', 'created_at', 'amount_cents']);
        $ledger = PaymentLedger::for($payments, (int) $agreement->total_price_cents);

        return new PaymentResource($payment->loadMissing(self::RELATIONS), $ledger[$payment->id] ?? null, self::paymentCan($agreement, $payment, auth()->user()));
    }

    /**
     * What this user may do with this payment. `update`/`delete` keep their meaning (the agreement
     * allows payment changes), minus confirmed payments for staff (Phase 8, decision 5). Staff may
     * still add slips to a confirmed payment, as proof, but not remove them.
     *
     * @param  array{update: bool, delete: bool}|null  $agreementCan
     * @return array{update: bool, delete: bool, add_slip: bool, remove_slip: bool, confirm: bool, unconfirm: bool}
     */
    public static function paymentCan(Agreement $agreement, AgreementPayment $payment, ?User $user, ?array $agreementCan = null): array
    {
        $changeable = ($agreementCan ?? self::can($agreement))['update'] && ! $payment->trashed();
        $confirmer = $user?->hasPermission(Permission::ConfirmPayments) ?? false;
        $unlocked = ! $payment->isConfirmed() || $confirmer;
        $confirmable = $confirmer && ! $agreement->trashed() && ! $payment->trashed();

        return [
            'update' => $changeable && $unlocked,
            'delete' => $changeable && $unlocked,
            'add_slip' => $changeable,
            'remove_slip' => $changeable && $unlocked,
            'confirm' => $confirmable && ! $payment->isConfirmed(),
            'unconfirm' => $confirmable && $payment->isConfirmed(),
        ];
    }

    /** @return array{update: bool, delete: bool} */
    public static function can(Agreement $agreement): array
    {
        $changeable = ! $agreement->trashed()
            && in_array($agreement->status, [AgreementStatus::Active, AgreementStatus::Paid], true)
            && $agreement->handed_over_on === null;

        return ['update' => $changeable, 'delete' => $changeable];
    }
}
