<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Receipts\CreateReceipt;
use App\Http\Controllers\Controller;
use App\Http\Requests\Receipts\StoreReceiptRequest;
use App\Http\Resources\ReceiptResource;
use App\Models\Receipt;
use App\Support\ReceiptNumbers;
use App\Support\Sql;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class ReceiptController extends Controller
{
    /** What ReceiptResource shows of each receipt. */
    private const RELATIONS = ['items', 'creator', 'statusChanger'];

    /**
     * Newest first, 20 at a time ("Load more" passes the next cursor).
     *
     * Order Histories sends `page` for numbered pages; `meta` then also has `totals` (every order
     * that matches, cancelled ones left out unless they are what's asked for) and `status_counts`
     * (each tab's count, for the other filters). `from` and `to` are the date printed on the receipt.
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
            'page' => ['nullable', 'integer', 'min:1'],
            'status' => ['nullable', Rule::in(Receipt::STATUS_FILTERS)],
            'service' => ['nullable', 'string', 'max:40'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
        ]);
        $perPage = $request->integer('per_page', 20);

        $filtered = Receipt::query()
            ->search($request->string('search'))
            ->when($request->input('service'), fn ($query, $service) => $query->where('delivery_service', $service))
            ->when($request->input('from'), fn ($query, $from) => $query->where('issued_on', '>=', $from))
            ->when($request->input('to'), fn ($query, $to) => $query->where('issued_on', '<=', $to));
        $matching = $filtered->clone()->when($request->input('status'), fn ($query, $status) => $query->statusFilter($status));

        $query = $matching->clone()->with(self::RELATIONS)->orderByDesc('created_at')->orderByDesc('id');

        if (! $request->filled('page')) {
            return ReceiptResource::collection($query->cursorPaginate($perPage)->withQueryString());
        }

        $totals = $matching->clone()
            ->when($request->input('status') !== Receipt::STATUS_CANCELLED, fn ($query) => $query->counted())
            ->toBase()
            ->selectRaw('count(*) as orders, coalesce(sum(final_total_cents), 0) as total_cents')
            ->first();

        return ReceiptResource::collection($query->paginate($perPage)->withQueryString())->additional(['meta' => [
            'totals' => ['orders' => (int) $totals->orders, 'total_cents' => (int) $totals->total_cents],
            'status_counts' => $this->statusCounts($filtered),
        ]]);
    }

    /**
     * How many orders each tab has.
     *
     * @param  Builder<Receipt>  $filtered
     * @return array<string, int>
     */
    private function statusCounts(Builder $filtered): array
    {
        $rows = $filtered->clone()->toBase()
            ->selectRaw("status, coalesce(delivery_service, '') = ? as is_pickup, count(*) as orders", [Receipt::SERVICE_PICKUP])
            ->groupBy('status', 'is_pickup')
            ->get();
        $count = fn (string $status, ?bool $pickup = null) => (int) $rows
            ->filter(fn (object $row) => $row->status === $status && ($pickup === null || (bool) $row->is_pickup === $pickup))
            ->sum('orders');

        return [
            'all' => (int) $rows->sum('orders'),
            'to_deliver' => $count(Receipt::STATUS_OPEN, false),
            'ready_for_pickup' => $count(Receipt::STATUS_OPEN, true),
            'completed' => $count(Receipt::STATUS_COMPLETED),
            'cancelled' => $count(Receipt::STATUS_CANCELLED),
        ];
    }

    /** 201 when created now, 200 when this receipt (same id) was already saved. */
    public function store(StoreReceiptRequest $request, CreateReceipt $createReceipt): JsonResponse
    {
        [$receipt, $created] = $createReceipt->handle($request->user(), $request->validated());

        return (new ReceiptResource($receipt))->response()->setStatusCode($created ? 201 : 200);
    }

    public function show(Receipt $receipt): ReceiptResource
    {
        return new ReceiptResource($receipt->load(self::RELATIONS));
    }

    /**
     * Any status to any other, so a mistake is easy to put right; who changed it and when is kept.
     * Sending the status it already has changes nothing.
     */
    public function updateStatus(Request $request, Receipt $receipt): ReceiptResource
    {
        $status = $request->validate(['status' => ['required', Rule::in(Receipt::STATUSES)]])['status'];

        if ($receipt->status !== $status) {
            $receipt->status = $status;
            $receipt->status_changed_at = now();
            $receipt->status_changed_by = $request->user()->id;
            $receipt->save();
        }

        return new ReceiptResource($receipt->load(self::RELATIONS));
    }

    /** Soft delete: the receipt can be restored (Undo now, Trash in Phase 5). */
    public function destroy(Receipt $receipt): Response
    {
        $receipt->delete();

        return response()->noContent();
    }

    public function restore(Receipt $receipt): ReceiptResource
    {
        $receipt->restore();

        return new ReceiptResource($receipt->load(self::RELATIONS));
    }

    public function nextNumber(ReceiptNumbers $numbers): JsonResponse
    {
        return response()->json(['data' => ['receipt_number' => $numbers->peek()]]);
    }

    /**
     * Product names used before, most recent first, for the product name autocomplete.
     *
     * `warranties` (plan-warranty.md W4): the warranty on the latest sale of each listed name that
     * had one, for auto-filling a product's warranty from its name. A name whose latest sale had no
     * warranty is left out. `data` stays the plain list, so older clients are unaffected.
     */
    public function productNames(Request $request): JsonResponse
    {
        $request->validate(['q' => ['nullable', 'string', 'max:100']]);
        $term = trim((string) $request->query('q', ''));

        $names = DB::table('receipt_items')
            ->join('receipts', 'receipts.id', '=', 'receipt_items.receipt_id')
            ->whereNull('receipts.deleted_at')
            ->where('receipt_items.name', '<>', '')
            ->when($term !== '', fn ($query) => $query->whereRaw(Sql::like('receipt_items.name'), ['%'.addcslashes($term, '\\%_').'%']))
            ->groupBy('receipt_items.name')
            ->orderByRaw('MAX(receipts.created_at) DESC')
            ->orderByRaw(Sql::alphabetical('receipt_items.name'))
            ->limit(500)
            ->pluck('receipt_items.name');

        return response()->json(['data' => $names, 'warranties' => $this->latestWarranties($names->all())]);
    }

    /**
     * The warranty on the latest sale of each name (numbered from its newest), for the names whose latest
     * sale had one. An object, so an empty map is `{}` in the JSON.
     *
     * @param  list<string>  $names
     */
    private function latestWarranties(array $names): object
    {
        if ($names === []) {
            return (object) [];
        }

        $sales = DB::table('receipt_items')
            ->join('receipts', 'receipts.id', '=', 'receipt_items.receipt_id')
            ->whereNull('receipts.deleted_at')
            ->whereIn('receipt_items.name', $names)
            ->select(['receipt_items.name', 'receipt_items.warranty_value', 'receipt_items.warranty_unit'])
            ->selectRaw('row_number() over (partition by receipt_items.name order by receipts.created_at desc, receipt_items.id desc) as place');
        $rows = DB::query()->fromSub($sales, 'sales')->where('place', 1)->orderByRaw(Sql::alphabetical('name'))->get();

        $warranties = [];
        foreach ($rows as $row) {
            if ($row->warranty_value !== null) {
                $warranties[$row->name] = ['value' => (int) $row->warranty_value, 'unit' => $row->warranty_unit];
            }
        }

        return (object) $warranties;
    }
}
