<?php

namespace App\Http\Resources;

use App\Models\AgreementPayment;
use App\Models\AgreementPaymentSlip;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Collection;

/**
 * A payment plus its place in the agreement's ledger ("Payment #N", balance after it), which is
 * computed from date order and passed in, never stored.
 *
 * @mixin AgreementPayment
 */
class PaymentResource extends JsonResource
{
    /**
     * @param  array{number: int, paid_after_cents: int, remaining_after_cents: int}|null  $ledger
     * @param  array{update: bool, delete: bool, add_slip?: bool, remove_slip?: bool, confirm?: bool, unconfirm?: bool}|null  $can
     */
    public function __construct($resource, private ?array $ledger = null, private ?array $can = null)
    {
        parent::__construct($resource);
    }

    /** @return array<string, mixed> */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'agreement_id' => $this->agreement_id,
            'number' => $this->ledger['number'] ?? null,
            'amount_cents' => $this->amount_cents,
            'currency' => $this->currency ?? 'USD',
            'amount_khr' => $this->amount_khr,
            'khr_rate' => $this->khr_rate,
            'paid_on' => $this->paid_on?->toDateString(),
            'method' => $this->method,
            'method_other' => $this->method_other ?? '',
            'note' => $this->note ?? '',
            'slips' => $this->orderedSlips()->map(fn (AgreementPaymentSlip $slip) => ['id' => $slip->id, 'url' => $slip->url()])->values(),
            'has_slip' => $this->slips->isNotEmpty(),
            // The first slip, for app versions before several slips.
            'slip_url' => $this->orderedSlips()->first()?->url(),
            'paid_after_cents' => $this->ledger['paid_after_cents'] ?? null,
            'remaining_after_cents' => $this->ledger['remaining_after_cents'] ?? null,
            'created_by' => $this->person('creator'),
            'updated_by' => $this->person('editor'),
            // Phase 8: the owner checked the money arrived. Confirmed with no person = confirmed
            // when checks started (payments recorded before then), or carried over from a swap.
            'confirmed_at' => $this->confirmed_at?->toIso8601String(),
            'confirmed_by' => $this->person('confirmer'),
            'confirmed_before_checks' => $this->confirmed_at !== null && $this->confirmed_by === null,
            // The details as this response shows them; confirming sends it back (plan §3.4).
            'version' => $this->version(),
            // With microseconds: the app orders same-day payments by it, like the server.
            'created_at' => $this->created_at?->format('Y-m-d\TH:i:s.uP'),
            'updated_at' => $this->updated_at?->toIso8601String(),
            'deleted_at' => $this->deleted_at?->toIso8601String(),
            'can' => $this->can ?? ['update' => false, 'delete' => false, 'add_slip' => false, 'remove_slip' => false, 'confirm' => false, 'unconfirm' => false],
        ];
    }

    /** @return array{id: int, name: string}|null */
    private function person(string $relation): ?array
    {
        if (! $this->relationLoaded($relation) || ! $this->{$relation}) {
            return null;
        }

        return ['id' => $this->{$relation}->id, 'name' => $this->{$relation}->name];
    }

    /** @return Collection<int, AgreementPaymentSlip> */
    private function orderedSlips(): Collection
    {
        return $this->slips->sortBy('position')->values();
    }
}
