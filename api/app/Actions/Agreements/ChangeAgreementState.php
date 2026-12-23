<?php

namespace App\Actions\Agreements;

use App\Enums\AgreementStatus;
use App\Enums\Permission;
use App\Models\Agreement;
use App\Models\User;
use App\Support\AgreementLifecycle;
use App\Support\CancellationLetter;
use App\Support\Money;
use Carbon\CarbonImmutable;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * The clause outcomes (plan §3.1): reminder sent, buyer replied, terminate, refund, cancel,
 * buyer cancels, reopen, hand-over and undo. Each one locks the agreement, checks it's allowed
 * in the current state, bumps `lock_version` (so an open editor notices) and writes the activity
 * log.
 */
final class ChangeAgreementState
{
    /** Clause 4: only once a reminder is actually due (3 months without payment or reply). */
    public function sendReminder(User $user, Agreement $agreement, string $sentOn): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user, $sentOn) {
            $this->requireStatus($a, [AgreementStatus::Active], 'agreements.lifecycle.not_active');
            $lifecycle = AgreementLifecycle::for($a);
            if (! in_array('reminder_due', $lifecycle['attention'], true)) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.reminder_not_due', [
                    'date' => $this->display($lifecycle['reminder_due_from']),
                ])]);
            }
            $this->requireNotBefore($sentOn, $a->approved_on?->toDateString(), 'sent_on');

            $a->reminder_sent_on = $sentOn;
            $this->save($a, $user, 'reminder_sent', ['sent_on' => $sentOn, 'reply_by' => CarbonImmutable::parse($sentOn)->addDays(AgreementLifecycle::REPLY_DAYS)->toDateString()]);
        });
    }

    /** Clause 4 "or reply": a reply restarts the 3-month clock, like a payment. */
    public function buyerReplied(User $user, Agreement $agreement, string $repliedOn, ?string $note): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user, $repliedOn, $note) {
            $this->requireStatus($a, [AgreementStatus::Active], 'agreements.lifecycle.not_active');
            $this->requireNotBefore($repliedOn, $a->approved_on?->toDateString(), 'replied_on');

            $a->buyer_replied_on = $repliedOn;
            $this->save($a, $user, 'buyer_replied', ['replied_on' => $repliedOn, 'note' => $note]);
        });
    }

    /** Clause 3 (buyer withdrew) or clause 4 (no payment or reply): payments are kept. */
    public function terminate(User $user, Agreement $agreement, string $reason, string $closedOn, ?string $note): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user, $reason, $closedOn, $note) {
            $this->requireStatus($a, [AgreementStatus::Active], 'agreements.lifecycle.not_active');
            $this->requireNotBefore($closedOn, $a->approved_on?->toDateString(), 'closed_on');
            $eligible = in_array('termination_eligible', AgreementLifecycle::for($a)['attention'], true);

            $a->status = AgreementStatus::Terminated;
            $a->closed_on = $closedOn;
            $a->close_reason = $reason;
            $a->close_note = $note;
            $this->save($a, $user, 'terminated', [
                'reason' => $reason,
                'closed_on' => $closedOn,
                'note' => $note,
                'total_paid_cents' => $a->totalPaidCents(),
                'clause4_met' => $eligible,
            ]);
        });
    }

    /** Clause 5: the seller can't deliver and pays back (by default everything paid). */
    public function refund(User $user, Agreement $agreement, mixed $amount, string $refundedOn, ?string $method, ?string $note): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user, $amount, $refundedOn, $method, $note) {
            $this->requireStatus($a, [AgreementStatus::Active, AgreementStatus::Paid], 'agreements.lifecycle.not_refundable');
            if ($a->handed_over_on) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.handed_over')]);
            }
            $paid = $a->totalPaidCents();
            if ($paid <= 0) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.nothing_to_refund')]);
            }
            $cents = Money::toCents($amount);
            if ($cents > $paid) {
                throw ValidationException::withMessages(['amount' => __('agreements.lifecycle.refund_too_much', ['paid' => '$'.number_format($paid / 100, 2)])]);
            }
            $this->requireNotBefore($refundedOn, $a->approved_on?->toDateString(), 'refunded_on');

            $previous = $a->status->value;
            $a->status = AgreementStatus::Refunded;
            $a->closed_on = $refundedOn;
            $a->close_reason = 'seller_refund';
            $a->close_note = $note;
            $a->refund_amount_cents = $cents;
            $a->refund_method = $method;
            $this->save($a, $user, 'refunded', [
                'amount_cents' => $cents,
                'total_paid_cents' => $paid,
                'refunded_on' => $refundedOn,
                'method' => $method,
                'note' => $note,
                'from' => $previous,
            ]);
        });
    }

    /** A draft, or an approved agreement nobody has paid on yet. */
    public function cancel(User $user, Agreement $agreement, ?string $note): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user, $note) {
            $this->requireStatus($a, [AgreementStatus::Draft, AgreementStatus::Active], 'agreements.lifecycle.not_cancellable');
            if ($a->status === AgreementStatus::Active && $a->paymentCount() > 0) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.cancel_has_payments')]);
            }

            $previous = $a->status->value;
            $a->status = AgreementStatus::Cancelled;
            $a->closed_on = today()->toDateString();
            $a->close_reason = 'cancelled';
            $a->close_note = $note;
            $this->save($a, $user, 'cancelled', ['note' => $note, 'from' => $previous]);
        });
    }

    /**
     * The buyer asked to stop (clause 3), with the cancellation letter: the payments are kept, the
     * rest is no longer owed and the goods aren't delivered. Only for an active agreement with at
     * least one payment (an unpaid one uses `cancel`). The letter's values are frozen in the entry.
     */
    public function buyerCancel(User $user, Agreement $agreement, string $requestedOn, ?string $note): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user, $requestedOn, $note) {
            $this->requireStatus($a, [AgreementStatus::Active], 'agreements.lifecycle.buyer_cancel_not_active');
            if ($a->paymentCount() === 0) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.buyer_cancel_no_payments')]);
            }
            $this->requireNotBefore($requestedOn, $a->approved_on?->toDateString(), 'requested_on');
            $lastPayment = $a->lastPaymentOn();
            if ($lastPayment !== null && $requestedOn < $lastPayment) {
                throw ValidationException::withMessages(['requested_on' => __('agreements.lifecycle.buyer_cancel_before_payment', ['date' => $this->display($lastPayment)])]);
            }

            $letter = CancellationLetter::snapshot($a, $requestedOn);
            $a->status = AgreementStatus::Cancelled;
            $a->closed_on = $requestedOn;
            $a->close_reason = Agreement::BUYER_REQUEST;
            $a->close_note = $note;
            $this->save($a, $user, CancellationLetter::EVENT, [
                'requested_on' => $requestedOn,
                'note' => $note,
                'total_paid_cents' => $letter['total_paid_cents'],
                'from' => AgreementStatus::Active->value,
                'letter' => $letter,
            ]);
        });
    }

    /**
     * Back to the state the agreement would be in without the closing: Draft if it was never
     * approved, otherwise Paid in full or Active from its payments. A pending reminder is cleared,
     * so a reopened agreement isn't immediately "can terminate" again.
     */
    public function reopen(User $user, Agreement $agreement, string $reason): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user, $reason) {
            if (! $a->status->isClosed()) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.not_closed')]);
            }
            // The money moved to the new agreement; undoing that isn't a reopen.
            if ($a->status === AgreementStatus::Swapped) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.swap_final')]);
            }
            // The buyer's letter says it can't be undone: only the owner may, to fix a mistake.
            if ($a->isBuyerCancelled() && ! $user->hasPermission(Permission::ReopenBuyerCancelled)) {
                throw new AuthorizationException(__('agreements.lifecycle.reopen_owner_only'));
            }

            $closed = [
                'status' => $a->status->value,
                'close_reason' => $a->close_reason,
                'closed_on' => $a->closed_on?->toDateString(),
                'refund_amount_cents' => $a->refund_amount_cents,
            ];

            if (! $a->approved_on) {
                $a->status = AgreementStatus::Draft;
            } elseif ($a->total_price_cents > 0 && $a->totalPaidCents() >= $a->total_price_cents) {
                $a->status = AgreementStatus::Paid;
                $a->paid_in_full_on ??= $a->lastPaymentOn();
            } else {
                $a->status = AgreementStatus::Active;
                $a->paid_in_full_on = null;
            }
            $a->closed_on = null;
            $a->close_reason = null;
            $a->close_note = null;
            $a->refund_amount_cents = null;
            $a->refund_method = null;
            $a->reminder_sent_on = null;
            $this->save($a, $user, 'reopened', ['reason' => $reason, 'to' => $a->status->value, 'closed' => $closed]);
        });
    }

    /** Clause 2 done: the goods reached the buyer. Ends the delivery countdown, locks payments. */
    public function handOver(User $user, Agreement $agreement, string $handedOverOn, ?string $note): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user, $handedOverOn, $note) {
            $this->requireStatus($a, [AgreementStatus::Paid], 'agreements.lifecycle.not_paid');
            if ($a->handed_over_on) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.already_handed_over')]);
            }
            $this->requireNotBefore($handedOverOn, $a->approved_on?->toDateString(), 'handed_over_on');

            $a->handed_over_on = $handedOverOn;
            $a->handed_over_by = $user->id;
            $this->save($a, $user, 'handed_over', ['handed_over_on' => $handedOverOn, 'note' => $note]);
        });
    }

    public function undoHandOver(User $user, Agreement $agreement): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user) {
            if ($a->status !== AgreementStatus::Paid || ! $a->handed_over_on) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.not_handed_over')]);
            }

            $previous = $a->handed_over_on->toDateString();
            $a->handed_over_on = null;
            $a->handed_over_by = null;
            $this->save($a, $user, 'hand_over_undone', ['handed_over_on' => $previous]);
        });
    }

    /**
     * Buyer link (Phase 6): a new random token each time it's turned on, so a link that was
     * turned off never works again. Not for drafts: there's nothing agreed to show yet.
     */
    public function enableShare(User $user, Agreement $agreement): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user) {
            if ($a->status === AgreementStatus::Draft) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.share_draft')]);
            }
            if ($a->share_enabled && $a->share_token) {
                return;
            }

            $a->share_token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
            $a->share_enabled = true;
            $this->save($a, $user, 'share_enabled', []);
        });
    }

    public function disableShare(User $user, Agreement $agreement): Agreement
    {
        return $this->locked($agreement, function (Agreement $a) use ($user) {
            if (! $a->share_enabled) {
                return;
            }

            $a->share_token = null;
            $a->share_enabled = false;
            $this->save($a, $user, 'share_disabled', []);
        });
    }

    /** @param  callable(Agreement): void  $change */
    private function locked(Agreement $agreement, callable $change): Agreement
    {
        return DB::transaction(function () use ($agreement, $change) {
            /** @var Agreement $locked */
            $locked = Agreement::query()->lockForUpdate()->findOrFail($agreement->getKey());
            $change($locked);

            return $locked;
        });
    }

    /** @param  array<string, mixed>  $properties */
    private function save(Agreement $agreement, User $user, string $event, array $properties): void
    {
        $agreement->updated_by = $user->id;
        $agreement->lock_version++;
        $agreement->save();
        AgreementActivity::log($agreement, $user, $event, $properties);
    }

    /** @param  list<AgreementStatus>  $allowed */
    private function requireStatus(Agreement $agreement, array $allowed, string $message): void
    {
        if (! in_array($agreement->status, $allowed, true)) {
            throw ValidationException::withMessages(['status' => __($message)]);
        }
    }

    private function requireNotBefore(string $date, ?string $earliest, string $field): void
    {
        if ($earliest !== null && $date < $earliest) {
            throw ValidationException::withMessages([$field => __('agreements.lifecycle.before_approval', ['date' => $this->display($earliest)])]);
        }
    }

    private function display(?string $date): string
    {
        return $date ? CarbonImmutable::parse($date)->format('d-m-Y') : '';
    }
}
