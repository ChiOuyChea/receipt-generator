<?php

use App\Models\Product;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    // Product names (plan P6): Khmer names now match however their words are separated, with a
    // space, a zero-width space (what a Khmer keyboard's space bar types) or nothing at all
    // (Product::nameKey). Only names with Khmer or a zero-width space can have a new key, so only
    // those are read again.
    // - receipt_items.name_key: set again, one update per distinct name.
    // - products.name_key: set again, unless another product already has the new key; those two
    //   stay apart, and saving the one left behind asks for another name, as any clash does.
    //   Typed lines that now match a product count as its sales.
    public function up(): void
    {
        $affected = fn (string $name) => preg_match('/[\x{200B}\p{Khmer}]/u', $name) === 1;

        DB::table('receipt_items')->select('name')->distinct()->orderBy('name')->pluck('name')
            ->filter($affected)
            ->each(function (string $name) {
                $key = Product::nameKey($name);
                DB::table('receipt_items')->where('name', $name)
                    ->where(fn ($query) => $query->whereNull('name_key')->orWhere('name_key', '<>', $key))
                    ->update(['name_key' => $key]);
            });

        DB::table('products')->orderBy('created_at')->orderBy('id')->get(['id', 'name', 'name_key'])
            ->filter(fn (object $product) => $affected($product->name))
            ->each(function (object $product) {
                $key = Product::nameKey($product->name);
                if ($key !== $product->name_key) {
                    if (DB::table('products')->where('name_key', $key)->exists()) {
                        return;
                    }
                    DB::table('products')->where('id', $product->id)->update(['name_key' => $key]);
                }
                DB::table('receipt_items')->whereNull('product_id')->where('name_key', $key)->update(['product_id' => $product->id]);
            });
    }

    // The new keys only join more spellings; nothing to undo.
    public function down(): void {}
};
