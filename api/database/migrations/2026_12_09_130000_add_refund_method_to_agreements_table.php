<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // How a clause 5 refund was paid back (same choices as payments). Additive and nullable.
    public function up(): void
    {
        Schema::table('agreements', function (Blueprint $table) {
            $table->string('refund_method', 20)->nullable()->after('refund_amount_cents');
            $table->index(['status', 'paid_in_full_on']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_refund_method_check CHECK (refund_method IS NULL OR refund_method IN ('cash', 'aba', 'acleda', 'wing', 'other'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE agreements DROP CONSTRAINT IF EXISTS agreements_refund_method_check');
        }

        Schema::table('agreements', function (Blueprint $table) {
            $table->dropIndex(['status', 'paid_in_full_on']);
            $table->dropColumn('refund_method');
        });
    }
};
