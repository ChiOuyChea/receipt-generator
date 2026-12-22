<?php

namespace App\Http\Controllers\Api\V1;

use App\Actions\Receipts\CreateReceipt;
use App\Http\Controllers\Controller;
use App\Http\Requests\Receipts\StoreReceiptRequest;
use App\Http\Resources\ReceiptResource;
use App\Models\Receipt;
use App\Support\ReceiptNumbers;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;

class ReceiptController extends Controller
{
    /** Newest first, 20 at a time ("Load more" passes the next cursor). */
    public function index(Request $request): AnonymousResourceCollection
    {
        $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);

        $receipts = Receipt::query()
            ->with(['items', 'creator'])
            ->search($request->string('search'))
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->cursorPaginate($request->integer('per_page', 20))
            ->withQueryString();

        return ReceiptResource::collection($receipts);
    }

    /** 201 when created now, 200 when this receipt (same id) was already saved. */
    public function store(StoreReceiptRequest $request, CreateReceipt $createReceipt): JsonResponse
    {
        [$receipt, $created] = $createReceipt->handle($request->user(), $request->validated());

        return (new ReceiptResource($receipt))->response()->setStatusCode($created ? 201 : 200);
    }

    public function show(Receipt $receipt): ReceiptResource
    {
        return new ReceiptResource($receipt->load(['items', 'creator']));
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

        return new ReceiptResource($receipt->load(['items', 'creator']));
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
            ->when($term !== '', fn ($query) => $query->where('receipt_items.name', 'ilike', '%'.addcslashes($term, '\\%_').'%'))
            ->groupBy('receipt_items.name')
            ->orderByRaw('MAX(receipts.created_at) DESC')
            ->orderBy('receipt_items.name')
            ->limit(500)
            ->pluck('receipt_items.name');

        return response()->json(['data' => $names, 'warranties' => $this->latestWarranties($names->all())]);
    }

    /**
     * The warranty on the latest sale of each name (Postgres DISTINCT ON), for the names whose latest
     * sale had one. An object, so an empty map is `{}` in the JSON.
     *
     * @param  list<string>  $names
     */
    private function latestWarranties(array $names): object
    {
        if ($names === []) {
            return (object) [];
        }

        $rows = DB::table('receipt_items')
            ->join('receipts', 'receipts.id', '=', 'receipt_items.receipt_id')
            ->whereNull('receipts.deleted_at')
            ->whereIn('receipt_items.name', $names)
            ->selectRaw('distinct on (receipt_items.name) receipt_items.name, receipt_items.warranty_value, receipt_items.warranty_unit')
            ->orderBy('receipt_items.name')
            ->orderByDesc('receipts.created_at')
            ->orderByDesc('receipt_items.id')
            ->get();

        $warranties = [];
        foreach ($rows as $row) {
            if ($row->warranty_value !== null) {
                $warranties[$row->name] = ['value' => (int) $row->warranty_value, 'unit' => $row->warranty_unit];
            }
        }

        return (object) $warranties;
    }
}
