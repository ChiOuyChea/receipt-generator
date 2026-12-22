<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Product warranties on receipts (plan-warranty.md §4.3). Additive: every new column is empty
    // on existing rows, and an empty warranty prints nothing, so old receipts are unchanged.
    // - receipt_items: the length (value + unit) and the last covered day, worked out on save.
    // - receipts: the warranty conditions as printed on that receipt (a snapshot).
    // - shop_settings: the shop's current conditions, printed on receipts with a warranty.
    public function up(): void
    {
        Schema::table('receipt_items', function (Blueprint $table) {
            $table->unsignedSmallInteger('warranty_value')->nullable()->after('unit_price_cents');
            $table->string('warranty_unit', 10)->nullable()->after('warranty_value');
            $table->date('warranty_ends_on')->nullable()->after('warranty_unit');
        });

        Schema::table('receipts', function (Blueprint $table) {
            $table->text('warranty_terms')->nullable()->after('notes');
        });

        Schema::table('shop_settings', function (Blueprint $table) {
            $table->text('warranty_terms')->nullable();
        });

        if (DB::getDriverName() === 'pgsql') {
            // All three empty, or all three set with a unit in its range (as Warranty::UNITS).
            // Every branch is true or false, never NULL: a CHECK that comes out NULL lets the row in.
            DB::statement('ALTER TABLE receipt_items ADD CONSTRAINT receipt_items_warranty_check CHECK ('
                .'(warranty_value IS NULL AND warranty_unit IS NULL AND warranty_ends_on IS NULL)'
                .' OR (warranty_value IS NOT NULL AND warranty_unit IS NOT NULL AND warranty_ends_on IS NOT NULL AND ('
                ."(warranty_unit = 'day' AND warranty_value BETWEEN 1 AND 365)"
                ." OR (warranty_unit = 'month' AND warranty_value BETWEEN 1 AND 60)"
                ." OR (warranty_unit = 'year' AND warranty_value BETWEEN 1 AND 10))))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE receipt_items DROP CONSTRAINT IF EXISTS receipt_items_warranty_check');
        }

        Schema::table('shop_settings', function (Blueprint $table) {
            $table->dropColumn('warranty_terms');
        });

        Schema::table('receipts', function (Blueprint $table) {
            $table->dropColumn('warranty_terms');
        });

        Schema::table('receipt_items', function (Blueprint $table) {
            $table->dropColumn(['warranty_value', 'warranty_unit', 'warranty_ends_on']);
        });
    }
};
