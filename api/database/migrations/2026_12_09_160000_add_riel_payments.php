<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Riel payments (Phase 6). Additive: the shop's default rate, and on each payment the currency,
    // the riel amount and the rate used. `amount_cents` stays the dollar value that counts.
    public function up(): void
    {
        Schema::table('shop_settings', function (Blueprint $table) {
            $table->unsignedInteger('khr_rate')->default(4100)->after('default_delivery_days');
        });

        Schema::table('agreement_payments', function (Blueprint $table) {
            $table->string('currency', 3)->default('USD')->after('amount_cents');
            $table->bigInteger('amount_khr')->nullable()->after('currency');
            $table->unsignedInteger('khr_rate')->nullable()->after('amount_khr');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE agreement_payments ADD CONSTRAINT agreement_payments_currency_check CHECK (currency = 'USD' OR (currency = 'KHR' AND amount_khr > 0 AND khr_rate > 0))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE agreement_payments DROP CONSTRAINT IF EXISTS agreement_payments_currency_check');
        }

        Schema::table('agreement_payments', function (Blueprint $table) {
            $table->dropColumn(['currency', 'amount_khr', 'khr_rate']);
        });

        Schema::table('shop_settings', function (Blueprint $table) {
            $table->dropColumn('khr_rate');
        });
    }
};
