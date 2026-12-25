<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Product sales (plan P6): each product's sales (Product::scopeWithSales) look up its lines by
    // product_id, so it needs an index. Additive; it takes the place of the foreign key's own index.
    public function up(): void
    {
        Schema::table('receipt_items', function (Blueprint $table) {
            $table->index('product_id');
        });
    }

    // MariaDB keeps an index for as long as the foreign key needs it; it goes with the column.
    public function down(): void {}
};
