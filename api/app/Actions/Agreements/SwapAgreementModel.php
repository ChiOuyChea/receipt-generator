<?php

namespace App\Actions\Agreements;

use App\Actions\Payments\RecordPayment;
use App\Actions\Payments\SyncAgreementBalance;
use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\User;
use App\Support\Money;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Clause 5 model swap (Phase 6): the seller can't supply the model and the buyer agrees to
 * another. Approved terms never change, so instead, in one transaction:
 *   1. a new agreement for the new model is created, already approved (the buyer agreed now);
 *   2. the money paid carries over as its first payment;
 *   3. the old agreement closes as "swapped", linked both ways. If the new price is below what
 *      was paid, the difference is recorded as refunded to the buyer.
 */
final class SwapAgreementModel
{
    public function __construct(private CreateAgreement $create, private RecordPayment $recordPayment) {}

    /**
     * @param  array{model: string, total_price: mixed, delivery_days?: ?int, note?: ?string, refund_method?: ?string}  $data
     * @return Agreement the new agreement
     */
    public function handle(User $user, Agreement $agreement, array $data): Agreement
    {
        return DB::transaction(function () use ($user, $agreement, $data) {
            /** @var Agreement $old */
            $old = Agreement::query()->lockForUpdate()->findOrFail($agreement->getKey());

            if (! in_array($old->status, [AgreementStatus::Active, AgreementStatus::Paid], true)) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.not_swappable')]);
            }
            if ($old->handed_over_on) {
                throw ValidationException::withMessages(['status' => __('agreements.lifecycle.handed_over')]);
            }

            $paid = $old->totalPaidCents();
            $price = Money::toCents($data['total_price']);
            $credit = min($paid, $price);
            $refund = $paid - $credit;
            $today = today()->toDateString();

            [$new] = $this->create->handle($user, [
                'model' => trim($data['model']),
                'total_price_cents' => $price,
                'buyer_name' => $old->buyer_name,
                'buyer_phone' => $old->buyer_phone,
                'seller_name' => $old->seller_name,
                'seller_phone' => $old->seller_phone,
                'delivery_days' => $data['delivery_days'] ?? $old->delivery_days,
                'internal_note' => $old->internal_note,
                // The same payment schedule (team only), counted from the swap.
                'payment_every' => $old->payment_every,
                'payment_unit' => $old->payment_unit,
            ]);

            $missing = $new->missingFields();
            if ($missing) {
                throw ValidationException::withMessages(
                    collect($missing)->mapWithKeys(fn ($field) => [$field => __("agreements.missing.{$field}")])->all(),
                );
            }

            $new->status = AgreementStatus::Active;
            $new->approved_on = $today;
            $new->approved_by = $user->id;
            $new->swapped_from_id = $old->id;
            $new->save();
            AgreementActivity::log($new, $user, 'swapped_from', ['from' => $old->number, 'model' => $old->model, 'credit_cents' => $credit]);

            if ($credit > 0) {
                [$carried] = $this->recordPayment->handle($user, $new, [
                    'id' => (string) Str::uuid(),
                    'amount' => number_format($credit / 100, 2, '.', ''),
                    'paid_on' => $today,
                    'note' => __('payments.carried_over', ['number' => $old->number]),
                ]);
                $this->carryConfirmation($old, $carried);
            }

            $old->status = AgreementStatus::Swapped;
            $old->closed_on = $today;
            $old->close_reason = 'swapped';
            $old->close_note = $data['note'] ?? null;
            $old->swapped_to_id = $new->id;
            $old->refund_amount_cents = $refund > 0 ? $refund : null;
            $old->refund_method = $refund > 0 ? ($data['refund_method'] ?? null) : null;
            $old->updated_by = $user->id;
            $old->lock_version++;
            $old->save();
            AgreementActivity::log($old, $user, 'swapped_to', [
                'to' => $new->number,
                'model' => $new->model,
                'total_price_cents' => $price,
                'credit_cents' => $credit,
                'refund_cents' => $refund,
                'note' => $data['note'] ?? null,
            ]);

            $fresh = $new->fresh();
            SyncAgreementBalance::handle($fresh, $user);

            return $fresh->fresh();
        });
    }

    /**
     * The carried-over credit is money already received on the old agreement, not new money
     * (Phase 8). It counts as confirmed when every payment it comes from was confirmed, by whoever
     * confirmed the latest of them; otherwise the owner checks it like any other payment.
     */
    private function carryConfirmation(Agreement $old, AgreementPayment $carried): void
    {
        $sources = $old->payments()->get(['id', 'confirmed_at', 'confirmed_by']);
        if ($sources->isEmpty() || $sources->contains(fn (AgreementPayment $p) => $p->confirmed_at === null)) {
            return;
        }

        $carried->confirmed_at = now();
        $carried->confirmed_by = $sources->sortByDesc('confirmed_at')->first(fn (AgreementPayment $p) => $p->confirmed_by !== null)?->confirmed_by;
        $carried->timestamps = false;
        $carried->save();
        $carried->timestamps = true;
    }
}
