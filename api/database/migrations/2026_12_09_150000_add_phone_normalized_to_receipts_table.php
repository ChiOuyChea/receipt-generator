<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Customers are recognised by phone digits across agreements and receipts (Phase 6). Additive:
    // a digits-only copy of the receipt's phone, filled in for existing receipts.
    public function up(): void
    {
        Schema::table('receipts', function (Blueprint $table) {
            $table->string('phone_normalized', 30)->nullable()->after('phone')->index();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("UPDATE receipts SET phone_normalized = NULLIF(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), '')");
        }
    }

    public function down(): void
    {
        Schema::table('receipts', function (Blueprint $table) {
            $table->dropIndex(['phone_normalized']);
            $table->dropColumn('phone_normalized');
        });
    }
};
