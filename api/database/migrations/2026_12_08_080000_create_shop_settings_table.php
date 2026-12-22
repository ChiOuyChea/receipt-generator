<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // One row (id = 1): the shop identity printed on receipts and agreements, plus defaults.
        Schema::create('shop_settings', function (Blueprint $table) {
            $table->unsignedSmallInteger('id')->primary();
            $table->string('shop_name', 120)->nullable();
            $table->string('shop_address', 255)->nullable();
            $table->string('shop_phone', 60)->nullable();
            $table->string('logo_path')->nullable();
            $table->string('receipt_number_prefix', 20)->default('ChiOuy');
            $table->string('agreement_number_prefix', 20)->default('AGR');
            $table->unsignedSmallInteger('default_delivery_days')->default(7);
            $table->timestamps();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE shop_settings ADD CONSTRAINT shop_settings_single_row CHECK (id = 1)');
            DB::statement('ALTER TABLE shop_settings ADD CONSTRAINT shop_settings_delivery_days CHECK (default_delivery_days BETWEEN 1 AND 365)');
        }

        DB::table('shop_settings')->insert(['id' => 1, 'created_at' => now(), 'updated_at' => now()]);
    }

    public function down(): void
    {
        Schema::dropIfExists('shop_settings');
    }
};
