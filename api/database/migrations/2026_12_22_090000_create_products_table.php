<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // The shop's product list (plan: product list and tap-to-add receipt screen, P2). Additive:
    // - products: what the shop sells, each with a photo, price, category and default warranty.
    //   `name_key` is the name tidied and lower-cased, so "iPhone 15" and "iphone  15" can't both
    //   exist. Hiding a product (`hidden_at`) takes it off the receipt screen; nothing is deleted.
    // - receipt_items.product_id: the product a line was tapped from, or empty for a typed line and
    //   for every receipt made before this. Receipts keep their own name and price either way.
    public function up(): void
    {
        Schema::create('products', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('name', 255);
            $table->string('name_key', 512)->unique();
            $table->bigInteger('price_cents');
            $table->string('category', 40)->nullable();
            $table->unsignedSmallInteger('warranty_value')->nullable();
            $table->string('warranty_unit', 10)->nullable();
            $table->string('photo_path')->nullable();
            $table->timestamp('hidden_at')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::table('receipt_items', function (Blueprint $table) {
            $table->foreignUuid('product_id')->nullable()->after('receipt_id')->constrained('products')->nullOnDelete();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE products ADD CONSTRAINT products_price_check CHECK (price_cents >= 0)');
            // Both empty, or both set with the count in its unit's range (as App\Support\Warranty::UNITS).
            // Every branch is true or false, never NULL: a CHECK that comes out NULL lets the row in.
            DB::statement('ALTER TABLE products ADD CONSTRAINT products_warranty_check CHECK ('
                .'(warranty_value IS NULL AND warranty_unit IS NULL)'
                .' OR (warranty_value IS NOT NULL AND warranty_unit IS NOT NULL AND ('
                ."(warranty_unit = 'day' AND warranty_value BETWEEN 1 AND 365)"
                ." OR (warranty_unit = 'month' AND warranty_value BETWEEN 1 AND 60)"
                ." OR (warranty_unit = 'year' AND warranty_value BETWEEN 1 AND 10))))");
        }
    }

    public function down(): void
    {
        Schema::table('receipt_items', function (Blueprint $table) {
            $table->dropConstrainedForeignId('product_id');
        });

        Schema::dropIfExists('products');
    }
};
