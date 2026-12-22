<?php

namespace App\Actions\Payments;

use App\Actions\Agreements\AgreementActivity;
use App\Enums\Permission;
use App\Exceptions\StalePaymentException;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\DB;
use Spatie\Activitylog\Facades\LogBatch;

/**
 * Payment confirmation (Phase 8, plan §3): the owner ticks off that a payment's money arrived.
 * Balances never depend on it. Confirming checks the payment still has the details the owner saw
 * (its version); it saves without touching updated_at, so confirming isn't an edit.
 */
final class ConfirmPayment
{
    /** Confirm one payment. Already confirmed is a no-op; a changed payment is a 409. */
    public function confirm(User $user, AgreementPayment $payment, string $version): AgreementPayment
    {
        return DB::transaction(function () use ($user, $payment, $version) {
            $locked = $this->lock($payment);
            if ($locked->isConfirmed()) {
                return $locked;
            }
            if ($locked->version() !== $version) {
                throw new StalePaymentException($locked->load('editor'));
            }

            $this->markConfirmed($locked, $user);

            return $locked;
        });
    }

    /** Back to "to confirm". Not confirmed is a no-op. */
    public function unconfirm(User $user, AgreementPayment $payment, ?string $reason = null): AgreementPayment
    {
        return DB::transaction(function () use ($user, $payment, $reason) {
            $locked = $this->lock($payment);
            if (! $locked->isConfirmed()) {
                return $locked;
            }

            $previous = ['confirmed_at' => $locked->confirmed_at->toIso8601String(), 'confirmed_by' => $locked->confirmed_by];
            $locked->confirmed_at = null;
            $locked->confirmed_by = null;
            $this->saveQuietly($locked);

            AgreementActivity::log($this->agreement($locked), $user, 'payment_unconfirmed', [
                ...$this->described($locked),
                'reason' => $reason,
                'previous' => $previous,
            ]);

            return $locked;
        });
    }

    /**
     * "Confirm all" (plan §3.4): each item carries the version the owner saw. Changed, already
     * confirmed and missing payments are skipped and reported, the rest are confirmed together in
     * one activity batch.
     *
     * @param  list<array{id: string, version: string}>  $items
     * @return array{confirmed: list<AgreementPayment>, skipped: list<array{id: string, reason: string}>}
     */
    public function confirmMany(User $user, array $items): array
    {
        return DB::transaction(fn () => LogBatch::withinBatch(function () use ($user, $items) {
            $confirmed = [];
            $skipped = [];
            $payments = AgreementPayment::query()
                ->whereKey(array_column($items, 'id'))
                ->whereHas('agreement')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            foreach ($items as $item) {
                $payment = $payments->get($item['id']);
                $reason = match (true) {
                    $payment === null => 'gone',
                    $payment->isConfirmed() => 'already',
                    $payment->version() !== $item['version'] => 'changed',
                    default => null,
                };

                if ($reason !== null) {
                    $skipped[] = ['id' => $item['id'], 'reason' => $reason];

                    continue;
                }

                $this->markConfirmed($payment, $user);
                $confirmed[] = $payment;
            }

            return ['confirmed' => $confirmed, 'skipped' => $skipped];
        }));
    }

    /**
     * Staff can't change a payment the owner confirmed (decision 5): no edit, delete, restore or
     * slip removal. Adding a slip only adds proof, so it stays open.
     */
    public static function assertMayChange(User $user, AgreementPayment $payment): void
    {
        if ($payment->isConfirmed() && ! $user->hasPermission(Permission::ConfirmPayments)) {
            throw new AuthorizationException(__('payments.confirmed_locked'));
        }
    }

    private function markConfirmed(AgreementPayment $payment, User $user): void
    {
        $payment->confirmed_at = now();
        $payment->confirmed_by = $user->id;
        $this->saveQuietly($payment);

        AgreementActivity::log($this->agreement($payment), $user, 'payment_confirmed', $this->described($payment));
    }

    /** The payment row, locked, as it is now. Its agreement may not be in Trash. */
    private function lock(AgreementPayment $payment): AgreementPayment
    {
        /** @var AgreementPayment $locked */
        $locked = AgreementPayment::query()->whereKey($payment->getKey())->whereHas('agreement')->lockForUpdate()->firstOrFail();

        return $locked;
    }

    private function agreement(AgreementPayment $payment): Agreement
    {
        return $payment->relationLoaded('agreement') && $payment->agreement
            ? $payment->agreement
            : $payment->agreement()->firstOrFail();
    }

    /** @return array<string, mixed> */
    private function described(AgreementPayment $payment): array
    {
        return [
            'payment_id' => $payment->id,
            'amount_cents' => $payment->amount_cents,
            'currency' => $payment->currency,
            'amount_khr' => $payment->amount_khr,
            'paid_on' => $payment->paid_on->toDateString(),
            'method' => $payment->method,
        ];
    }

    /** Confirming is not an edit: updated_at (the payment's version) stays as it was. */
    private function saveQuietly(AgreementPayment $payment): void
    {
        $payment->timestamps = false;
        try {
            $payment->save();
        } finally {
            $payment->timestamps = true;
        }
    }
}
