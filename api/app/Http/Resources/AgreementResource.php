<?php

namespace App\Http\Resources;

use App\Actions\Agreements\RevertAgreementToDraft;
use App\Enums\AgreementStatus;
use App\Enums\Permission;
use App\Models\Agreement;
use App\Support\AgreementLifecycle;
use App\Support\CancellationLetter;
use App\Support\PaymentPayload;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Agreement */
class AgreementResource extends JsonResource
{
    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        $user = $request->user();
        $trashed = $this->trashed();
        $canDelete = $user?->hasPermission(Permission::DeleteRecords) ?? false;
        $missing = $this->missingFields();
        $lifecycle = AgreementLifecycle::for($this->resource);
        $status = $this->status;
        $paidSomething = $this->totalPaidCents() > 0;
        // A buyer-cancelled agreement: its letter told the buyer it's final, so only the owner reopens.
        $mayReopen = ! $this->isBuyerCancelled() || ($user?->hasPermission(Permission::ReopenBuyerCancelled) ?? false);

        return [
            'id' => $this->id,
            'number' => $this->number,
            'status' => $this->status->value,
            'template_version' => $this->template_version,
            'title' => $this->title ?? '',
            'title_is_custom' => $this->title_is_custom,
            'model' => $this->model ?? '',
            'total_price_cents' => $this->total_price_cents,
            'buyer_name' => $this->buyer_name ?? '',
            'buyer_phone' => $this->buyer_phone ?? '',
            'seller_name' => $this->seller_name ?? '',
            'seller_phone' => $this->seller_phone ?? '',
            'delivery_days' => $this->delivery_days,
            'internal_note' => $this->internal_note ?? '',
            // Payment schedule (Phase 7c, team only). The next date and its flags come with the
            // lifecycle fields below (next_payment_on, next_payment_days).
            'payment_every' => $this->payment_every,
            'payment_unit' => $this->payment_unit,
            'approved_on' => $this->approved_on?->toDateString(),
            'approved_by' => $this->person('approver'),
            // Derived balance (plan §3.3): always computed from the payments, never stored.
            'total_paid_cents' => $this->totalPaidCents(),
            'remaining_cents' => $this->remainingCents(),
            'progress_pct' => $this->progressPercent(),
            'payment_count' => $this->paymentCount(),
            'last_payment_on' => $this->lastPaymentOn(),
            'paid_in_full_on' => $this->paid_in_full_on?->toDateString(),
            'delivery_due_on' => $this->deliveryDueOn()?->toDateString(),
            'handed_over_on' => $this->handed_over_on?->toDateString(),
            'handed_over_by' => $this->person('handoverUser'),
            // Clause outcomes (plan §3.1, §3.3).
            'reminder_sent_on' => $this->reminder_sent_on?->toDateString(),
            'buyer_replied_on' => $this->buyer_replied_on?->toDateString(),
            'closed_on' => $this->closed_on?->toDateString(),
            'close_reason' => $this->close_reason,
            'close_note' => $this->close_note ?? '',
            'refund_amount_cents' => $this->refund_amount_cents,
            'refund_method' => $this->refund_method,
            // Buyer cancels: the letter's frozen values, who recorded it and when (null otherwise).
            'buyer_cancellation' => CancellationLetter::present($this->resource),
            // Buyer link (Phase 6): the token only while the link is on.
            'share_token' => $this->share_enabled ? $this->share_token : null,
            'swapped_from' => $this->link('swappedFrom'),
            'swapped_to' => $this->link('swappedTo'),
            'receipt' => $this->relationLoaded('receipt') && $this->receipt ? ['id' => $this->receipt->id, 'number' => $this->receipt->receipt_number, 'status' => $this->receipt->status] : null,
            ...$lifecycle,
            'created_by' => $this->person('creator'),
            'updated_by' => $this->person('editor'),
            'created_at' => $this->created_at?->toIso8601String(),
            'updated_at' => $this->updated_at?->toIso8601String(),
            'deleted_at' => $this->deleted_at?->toIso8601String(),
            'lock_version' => $this->lock_version,
            'missing_fields' => $missing,
            'editable_fields' => $trashed ? [] : $this->status->editableFields(),
            'can' => [
                'update' => ! $trashed,
                'approve' => ! $trashed && $this->status === AgreementStatus::Draft && $missing === [],
                'revert' => ! $trashed && $this->status === AgreementStatus::Active && ! RevertAgreementToDraft::hasPayments($this->resource),
                'duplicate' => ! $trashed,
                'delete' => ! $trashed && $canDelete,
                'restore' => $trashed && $canDelete,
                'record_payment' => ! $trashed && $this->status === AgreementStatus::Active,
                'change_payments' => PaymentPayload::can($this->resource)['update'],
                'send_reminder' => ! $trashed && in_array('reminder_due', $lifecycle['attention'], true),
                'buyer_replied' => ! $trashed && $status === AgreementStatus::Active,
                'terminate' => ! $trashed && $status === AgreementStatus::Active,
                'refund' => ! $trashed && in_array($status, [AgreementStatus::Active, AgreementStatus::Paid], true) && ! $this->handed_over_on && $paidSomething,
                'cancel' => ! $trashed && ($status === AgreementStatus::Draft || ($status === AgreementStatus::Active && $this->paymentCount() === 0)),
                'buyer_cancel' => ! $trashed && $status === AgreementStatus::Active && $this->paymentCount() > 0,
                'reopen' => ! $trashed && $status->isClosed() && $status !== AgreementStatus::Swapped && $mayReopen,
                'share' => ! $trashed && $status !== AgreementStatus::Draft,
                'swap' => ! $trashed && in_array($status, [AgreementStatus::Active, AgreementStatus::Paid], true) && ! $this->handed_over_on,
                'hand_over' => ! $trashed && $status === AgreementStatus::Paid && ! $this->handed_over_on,
                'undo_hand_over' => ! $trashed && $status === AgreementStatus::Paid && (bool) $this->handed_over_on,
            ],
        ];
    }

    /** @return array{id: string, number: string}|null */
    private function link(string $relation): ?array
    {
        if (! $this->relationLoaded($relation) || ! $this->{$relation}) {
            return null;
        }

        return ['id' => $this->{$relation}->id, 'number' => $this->{$relation}->number];
    }

    /** @return array{id: int, name: string}|null */
    private function person(string $relation): ?array
    {
        if (! $this->relationLoaded($relation) || ! $this->{$relation}) {
            return null;
        }

        return ['id' => $this->{$relation}->id, 'name' => $this->{$relation}->name];
    }
}
