<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\AgreementPaymentSlip;
use App\Models\Receipt;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

/**
 * Trash (plan §5.7, owner only): deleted agreements and receipts, newest first. Restoring uses
 * the existing restore endpoints; "Delete forever" removes the record and its files for good.
 */
class TrashController extends Controller
{
    private const LIMIT = 200;

    public function index(): JsonResponse
    {
        $agreements = Agreement::onlyTrashed()->withBalance()->latest('deleted_at')->limit(self::LIMIT)->get()
            ->map(fn (Agreement $a) => [
                'id' => $a->id,
                'number' => $a->number,
                'status' => $a->status->value,
                'model' => $a->model ?? '',
                'buyer_name' => $a->buyer_name ?? '',
                'total_price_cents' => $a->total_price_cents,
                'total_paid_cents' => $a->totalPaidCents(),
                'payment_count' => $a->paymentCount(),
                'deleted_at' => $a->deleted_at?->toIso8601String(),
            ]);

        $receipts = Receipt::onlyTrashed()->latest('deleted_at')->limit(self::LIMIT)->get()
            ->map(fn (Receipt $r) => [
                'id' => $r->id,
                'receipt_number' => $r->receipt_number,
                'customer_name' => $r->customer_name ?? '',
                'phone' => $r->phone ?? '',
                'final_total_cents' => $r->final_total_cents,
                'issued_on' => $r->issued_on?->toDateString(),
                'deleted_at' => $r->deleted_at?->toIso8601String(),
            ]);

        return response()->json(['data' => ['agreements' => $agreements, 'receipts' => $receipts]]);
    }

    /** Only from Trash: the agreement, its payments and their slip photos are removed for good. */
    public function destroyAgreement(Agreement $agreement): Response
    {
        $this->requireTrashed($agreement->trashed());

        $slips = AgreementPaymentSlip::query()
            ->whereIn('payment_id', AgreementPayment::withTrashed()->where('agreement_id', $agreement->id)->select('id'))
            ->pluck('path');
        DB::transaction(function () use ($agreement) {
            AgreementPayment::withTrashed()->where('agreement_id', $agreement->id)->forceDelete();
            $agreement->forceDelete();
        });
        Storage::disk('local')->delete($slips->all());
        Storage::disk('local')->deleteDirectory("slips/{$agreement->id}");

        return response()->noContent();
    }

    public function destroyReceipt(Receipt $receipt): Response
    {
        $this->requireTrashed($receipt->trashed());

        $receipt->forceDelete();

        return response()->noContent();
    }

    private function requireTrashed(bool $trashed): void
    {
        if (! $trashed) {
            throw ValidationException::withMessages(['status' => __('agreements.lifecycle.not_in_trash')]);
        }
    }
}
