<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Products\ImportProductsRequest;
use App\Http\Resources\ProductResource;
use App\Models\Product;
use App\Models\Receipt;
use App\Support\Sql;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

/**
 * "Import from past receipts" (plan P4): the names typed on past receipts become products.
 * Owner and staff alike, as adding a product. The app groups the spellings and picks what joins.
 */
class ProductImportController extends Controller
{
    /** The most names listed; a shop types far fewer. */
    public const MAX_NAMES = 2000;

    /**
     * Each name on past receipts' lines not linked to a product yet, receipts in the Trash and cancelled orders left out:
     * how many sold, on how many lines, the latest receipt date, and the price and warranty of its
     * latest sale. Spelled exactly as typed: the app groups spellings that differ only in capitals
     * or spaces. Most sold first.
     */
    public function pastSales(): JsonResponse
    {
        $lines = fn () => DB::table('receipt_items')
            ->join('receipts', 'receipts.id', '=', 'receipt_items.receipt_id')
            ->whereNull('receipts.deleted_at')
            ->where('receipts.status', '<>', Receipt::STATUS_CANCELLED)
            ->whereNull('receipt_items.product_id')
            ->where('receipt_items.name', '<>', '');

        $rows = $lines()
            ->groupBy('receipt_items.name')
            ->select('receipt_items.name')
            ->selectRaw('SUM(receipt_items.quantity) AS quantity, COUNT(*) AS line_count, MAX(receipts.issued_on) AS last_sold_on')
            ->orderByDesc('quantity')
            ->orderByRaw(Sql::alphabetical('receipt_items.name'))
            ->limit(self::MAX_NAMES)
            ->get();

        // The latest sale of each name (numbered from its newest), for its price and warranty.
        $latest = $rows->isEmpty() ? collect() : DB::query()
            ->fromSub($lines()
                ->whereIn('receipt_items.name', $rows->pluck('name')->all())
                ->select(['receipt_items.name', 'receipt_items.unit_price_cents', 'receipt_items.warranty_value', 'receipt_items.warranty_unit'])
                ->selectRaw('row_number() over (partition by receipt_items.name order by receipts.issued_on desc, receipts.created_at desc, receipt_items.id desc) as place'), 'sales')
            ->where('place', 1)
            ->get()
            ->keyBy('name');

        return response()->json([
            'data' => $rows->map(fn (object $row) => [
                'name' => $row->name,
                'quantity' => ProductResource::number($row->quantity),
                'lines' => (int) $row->line_count,
                'last_sold_on' => $row->last_sold_on,
                'price_cents' => (int) $latest[$row->name]->unit_price_cents,
                'warranty_value' => $latest[$row->name]->warranty_value === null ? null : (int) $latest[$row->name]->warranty_value,
                'warranty_unit' => $latest[$row->name]->warranty_unit,
            ])->values(),
        ]);
    }

    /**
     * Adds the products (no photo yet: "Needs photo") and counts the past sales of their names, and
     * of the other spellings given, toward them. A name that's already a product isn't added
     * again: its spellings count toward that product. Answers with the whole list, as the index,
     * and how many products were added and lines linked.
     */
    public function import(ImportProductsRequest $request): JsonResponse
    {
        $run = fn () => DB::transaction(function () use ($request) {
            $userId = $request->user()->id;
            $created = 0;
            $linked = 0;

            foreach ($request->newProducts() as ['fields' => $fields, 'names' => $names]) {
                $product = Product::findByName($fields['name']);
                if (! $product) {
                    $product = new Product($fields);
                    $product->category = Product::categorySpelling($fields['category']);
                    $product->created_by = $userId;
                    $product->updated_by = $userId;
                    $product->save();
                    $created++;
                }
                $linked += $product->linkSales($names);
            }

            foreach ($request->links() as $link) {
                $linked += Product::query()->findOrFail($link['product_id'])->linkSales($link['names']);
            }

            return ['created' => $created, 'linked' => $linked];
        });

        try {
            $counts = $run();
        } catch (UniqueConstraintViolationException) {
            // Someone added one of these names meanwhile: this time it's found and linked instead.
            $counts = $run();
        }

        return ProductResource::collection(Product::query()->withSales()->orderByRaw(Sql::alphabetical('name_key'))->get())
            ->additional($counts)
            ->response();
    }
}
