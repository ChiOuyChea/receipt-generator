<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Resources\ProductResource;
use App\Models\Agreement;
use App\Models\AgreementPayment;
use App\Models\Product;
use App\Models\Receipt;
use App\Models\ShopSetting;
use App\Models\User;
use App\Support\AgreementLifecycle;
use App\Support\Sql;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Owner export (plan §4.3 "Backups"): everything as one JSON file, plus agreements and payments as
 * CSV for a spreadsheet, and the product list as CSV. Streamed in chunks, so a large history
 * doesn't need much memory. Deleted (Trash) records are left out; passwords and sessions are never
 * exported. Hidden products are kept: receipts may point at them. Photos stay on the server.
 */
class ExportController extends Controller
{
    public function json(): StreamedResponse
    {
        $filename = 'receipt-pdf-export-'.today()->toDateString().'.json';

        return response()->streamDownload(function () {
            $shop = ShopSetting::current();
            echo '{"exported_at":'.json_encode(now()->toIso8601String());
            echo ',"shop":'.json_encode($shop->only(['shop_name', 'shop_address', 'shop_phone', 'receipt_number_prefix', 'agreement_number_prefix', 'default_delivery_days', 'khr_rate', 'default_payment_every', 'default_payment_unit', 'warranty_terms']), JSON_UNESCAPED_UNICODE);
            echo ',"users":'.json_encode(User::query()->orderBy('id')->get(['id', 'name', 'username', 'role', 'is_active']), JSON_UNESCAPED_UNICODE);

            $this->streamArray('receipts', Receipt::query()->with('items')->orderBy('issued_on')->orderBy('id'), fn (Receipt $r) => [
                ...$r->only(['id', 'receipt_number', 'issued_on', 'template_type', 'customer_name', 'phone', 'delivery_address', 'delivery_service', 'delivery_service_custom', 'delivery_fee_cents', 'discount_cents', 'fixed_total_cents', 'subtotal_cents', 'final_total_cents', 'notes', 'warranty_terms', 'origin', 'agreement_id', 'created_by', 'status', 'status_changed_by']),
                'status_changed_at' => $r->status_changed_at?->toIso8601String(),
                'issued_on' => $r->issued_on?->toDateString(),
                'items' => $r->items->map(fn ($item) => [
                    ...$item->only(['position', 'name', 'quantity', 'unit_price_cents', 'warranty_value', 'warranty_unit']),
                    'warranty_ends_on' => $item->warranty_ends_on?->toDateString(),
                    // The product the line was sold as (P5), or null for a typed item.
                    'product_id' => $item->product_id,
                ])->values(),
            ]);

            $this->streamArray('products', Product::query()->orderByRaw(Sql::alphabetical('name_key')), fn (Product $p) => [
                ...$p->only(['id', 'name', 'category', 'price_cents', 'warranty_value', 'warranty_unit', 'created_by', 'updated_by']),
                'hidden' => $p->isHidden(),
                'has_photo' => $p->photo_path !== null,
                'created_at' => $p->created_at?->toIso8601String(),
                'updated_at' => $p->updated_at?->toIso8601String(),
            ]);

            $this->streamArray('agreements', Agreement::query()->with(['payments' => fn ($q) => $q->withCount('slips')->orderBy('paid_on')->orderBy('created_at')->orderBy('id')])->orderBy('number'), fn (Agreement $a) => [
                ...$a->only(['id', 'number', 'status', 'template_version', 'title', 'model', 'total_price_cents', 'buyer_name', 'buyer_phone', 'seller_name', 'seller_phone', 'delivery_days', 'internal_note', 'close_reason', 'close_note', 'refund_amount_cents', 'refund_method', 'receipt_id', 'created_by', 'payment_every', 'payment_unit']),
                'status' => $a->status->value,
                ...collect(['approved_on', 'paid_in_full_on', 'handed_over_on', 'reminder_sent_on', 'buyer_replied_on', 'closed_on'])
                    ->mapWithKeys(fn (string $field) => [$field => $a->{$field}?->toDateString()])->all(),
                'payments' => $a->payments->map(fn (AgreementPayment $p) => [
                    ...$p->only(['id', 'amount_cents', 'currency', 'amount_khr', 'khr_rate', 'method', 'method_other', 'note', 'created_by']),
                    'paid_on' => $p->paid_on->toDateString(),
                    'has_slip' => $p->slips_count > 0,
                    'slip_count' => $p->slips_count,
                    'confirmed_at' => $p->confirmed_at?->toIso8601String(),
                    'confirmed_by' => $p->confirmed_by,
                ])->values(),
            ]);

            echo '}';
        }, $filename, ['Content-Type' => 'application/json; charset=utf-8']);
    }

    public function agreementsCsv(): StreamedResponse
    {
        return $this->csv('agreements', [
            'number', 'status', 'model', 'total_price', 'total_paid', 'remaining', 'payments', 'last_payment_on',
            'buyer_name', 'buyer_phone', 'seller_name', 'seller_phone', 'delivery_days',
            'approved_on', 'paid_in_full_on', 'handed_over_on', 'closed_on', 'close_reason', 'refund_amount',
            // Added in Phase 7c, at the end so existing columns keep their places.
            'payment_every', 'payment_unit', 'next_payment_on',
        ], Agreement::query()->withBalance()->orderBy('number'), fn (Agreement $a) => [
            $a->number, $a->status->value, $a->model, self::money($a->total_price_cents), self::money($a->totalPaidCents()),
            self::money($a->remainingCents()), $a->paymentCount(), $a->lastPaymentOn(),
            $a->buyer_name, $a->buyer_phone, $a->seller_name, $a->seller_phone, $a->delivery_days,
            $a->approved_on?->toDateString(), $a->paid_in_full_on?->toDateString(), $a->handed_over_on?->toDateString(),
            $a->closed_on?->toDateString(), $a->close_reason, self::money($a->refund_amount_cents),
            $a->payment_every, $a->payment_unit, AgreementLifecycle::for($a)['next_payment_on'],
        ]);
    }

    /** The product list with its sales (Trash left out), as on the Products page. */
    public function productsCsv(): StreamedResponse
    {
        return $this->csv('products', ['name', 'category', 'price', 'warranty_value', 'warranty_unit', 'hidden', 'has_photo', 'sold', 'sold_last_90_days', 'last_sold_on', 'added_on'],
            Product::query()->withSales()->orderByRaw(Sql::alphabetical('name_key')),
            fn (Product $p) => [
                $p->name, $p->category, self::money($p->price_cents), $p->warranty_value, $p->warranty_unit,
                $p->isHidden() ? 'yes' : 'no', $p->photo_path !== null ? 'yes' : 'no',
                ProductResource::number($p->sold_quantity ?? 0), ProductResource::number($p->recent_quantity ?? 0),
                $p->last_sold_on ?: null, $p->created_at?->toDateString(),
            ]);
    }

    public function paymentsCsv(): StreamedResponse
    {
        // Confirmation columns (Phase 8) come last, so the earlier columns keep their places.
        return $this->csv('payments', ['agreement', 'buyer_name', 'paid_on', 'amount', 'currency', 'amount_khr', 'khr_rate', 'method', 'note', 'recorded_by', 'recorded_at', 'confirmed_at', 'confirmed_by'],
            AgreementPayment::query()->whereHas('agreement')->with(['agreement:id,number,buyer_name', 'creator:id,name', 'confirmer:id,name'])->orderBy('paid_on')->orderBy('created_at')->orderBy('id'),
            fn (AgreementPayment $p) => [
                $p->agreement->number, $p->agreement->buyer_name, $p->paid_on->toDateString(), self::money($p->amount_cents),
                $p->currency, $p->amount_khr, $p->khr_rate,
                $p->method === 'other' ? ($p->method_other ?: 'other') : $p->method, $p->note, $p->creator?->name, $p->created_at?->toIso8601String(),
                $p->confirmed_at?->toIso8601String(), $p->confirmer?->name,
            ]);
    }

    /**
     * @param  Builder<Model>  $query
     * @param  callable(mixed): array<string, mixed>  $map
     */
    private function streamArray(string $key, $query, callable $map): void
    {
        echo ',"'.$key.'":[';
        $first = true;
        foreach ($query->lazy(200) as $model) {
            echo ($first ? '' : ',').json_encode($map($model), JSON_UNESCAPED_UNICODE);
            $first = false;
        }
        echo ']';
    }

    /**
     * @param  list<string>  $header
     * @param  Builder<Model>  $query
     * @param  callable(mixed): list<mixed>  $row
     */
    private function csv(string $name, array $header, $query, callable $row): StreamedResponse
    {
        return response()->streamDownload(function () use ($header, $query, $row) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF"); // UTF-8 BOM: Excel then shows Khmer names correctly.
            fputcsv($out, $header);
            foreach ($query->lazy(200) as $model) {
                fputcsv($out, array_map(fn ($value) => self::safeCell($value), $row($model)));
            }
            fclose($out);
        }, "{$name}-".today()->toDateString().'.csv', ['Content-Type' => 'text/csv; charset=utf-8']);
    }

    private static function money(?int $cents): ?string
    {
        return $cents === null ? null : number_format($cents / 100, 2, '.', '');
    }

    /** A cell starting with = + - @ would run as a formula in a spreadsheet; prefix it with '. */
    private static function safeCell(mixed $value): mixed
    {
        if (is_string($value) && $value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'".$value;
        }

        return $value;
    }
}
