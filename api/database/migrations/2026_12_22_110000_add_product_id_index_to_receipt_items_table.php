<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Product sales (plan P6). PostgreSQL doesn't index a foreign key by itself, and each product's
    // sales (Product::scopeWithSales) look up its lines by product_id: without this, every count
    // reads all receipt lines. Additive.
    public function up(): void
    {
        Schema::table('receipt_items', function (Blueprint $table) {
            $table->index('product_id');
        });
    }

    public function down(): void
    {
        Schema::table('receipt_items', function (Blueprint $table) {
            $table->dropIndex(['product_id']);
        });
    }
};
