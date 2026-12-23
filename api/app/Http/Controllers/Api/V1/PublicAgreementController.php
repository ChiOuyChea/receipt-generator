<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\AgreementTemplate;
use App\Models\ShopSetting;
use App\Support\CancellationLetter;
use App\Support\PaymentLedger;
use Illuminate\Http\JsonResponse;

/**
 * The buyer's read-only page (Phase 6): reached with the agreement's secret link, no login.
 * Only what the buyer already knows: the terms, the balance, each payment and, once the buyer
 * cancelled, the letter they were sent. No payment notes, slips, staff names or internal note,
 * and the buyer's phone partly hidden in case the link is forwarded. A turned-off link answers
 * 404, like an unknown one.
 */
class PublicAgreementController extends Controller
{
    public function show(string $token): JsonResponse
    {
        $agreement = Agreement::query()
            ->withBalance()
            ->where('share_token', $token)
            ->where('share_enabled', true)
            ->first();

        abort_if(! $agreement, 404);

        $payments = $agreement->payments()->get();
        $ledger = PaymentLedger::for($payments, (int) $agreement->total_price_cents);
        $shop = ShopSetting::current();

        $data = [
            'shop' => [
                'name' => $shop->shop_name ?? '',
                'address' => $shop->shop_address ?? '',
                'phone' => $shop->shop_phone ?? '',
                'logo_url' => $shop->logo_path ? route('shop.logo', ['v' => $shop->updated_at?->timestamp], absolute: false) : null,
            ],
            'agreement' => [
                'number' => $agreement->number,
                'status' => $agreement->status->value,
                'template_version' => $agreement->template_version,
                'title' => $agreement->title ?? '',
                'model' => $agreement->model ?? '',
                'total_price_cents' => $agreement->total_price_cents,
                'buyer_name' => $agreement->buyer_name ?? '',
                'buyer_phone' => self::maskPhone($agreement->buyer_phone),
                'seller_name' => $agreement->seller_name ?? '',
                'seller_phone' => $agreement->seller_phone ?? '',
                'delivery_days' => $agreement->delivery_days,
                'approved_on' => $agreement->approved_on?->toDateString(),
                'paid_in_full_on' => $agreement->paid_in_full_on?->toDateString(),
                'delivery_due_on' => $agreement->deliveryDueOn()?->toDateString(),
                'handed_over_on' => $agreement->handed_over_on?->toDateString(),
                'closed_on' => $agreement->closed_on?->toDateString(),
                'close_reason' => $agreement->close_reason,
                'total_paid_cents' => $agreement->totalPaidCents(),
                'remaining_cents' => $agreement->remainingCents(),
                'progress_pct' => $agreement->progressPercent(),
                'payment_count' => $agreement->paymentCount(),
            ],
            'payments' => $payments
                ->sortBy(fn (AgreementPayment $p) => $ledger[$p->id]['number'])
                ->values()
                ->map(fn (AgreementPayment $p) => [
                    'id' => $p->id,
                    'number' => $ledger[$p->id]['number'],
                    'paid_on' => $p->paid_on->toDateString(),
                    'amount_cents' => $p->amount_cents,
                    'currency' => $p->currency,
                    'amount_khr' => $p->amount_khr,
                    'khr_rate' => $p->khr_rate,
                    'method' => $p->method,
                    'method_other' => $p->method === 'other' ? ($p->method_other ?? '') : '',
                    'paid_after_cents' => $ledger[$p->id]['paid_after_cents'],
                    'remaining_after_cents' => $ledger[$p->id]['remaining_after_cents'],
                ]),
            // The wording this agreement was agreed with (version 1 is built into the app).
            'template' => $agreement->template_version > 1 ? AgreementTemplate::query()->find($agreement->template_version)?->content : null,
            // Cancelled at the buyer's request: the letter they were sent (phone hidden, no staff name).
            'cancellation_letter' => CancellationLetter::present($agreement, forBuyer: true),
        ];

        return response()->json(['data' => $data])->withHeaders([
            'Cache-Control' => 'no-store',
            'X-Robots-Tag' => 'noindex, nofollow',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    /** "098 765 432" → "098 ••• 432": enough for the buyer to recognise, not to call. */
    public static function maskPhone(?string $phone): string
    {
        $phone = trim((string) $phone);
        $digits = preg_replace('/\D/', '', $phone);
        $count = strlen($digits);
        if ($count < 7) {
            return $phone;
        }

        $seen = 0;
        $out = '';
        foreach (str_split($phone) as $char) {
            if (ctype_digit($char)) {
                $seen++;
                $out .= ($seen <= 3 || $seen > $count - 3) ? $char : '•';
            } else {
                $out .= $char;
            }
        }

        return preg_replace('/•[\s\-•]*•/u', '•••', $out) ?? $out;
    }
}
