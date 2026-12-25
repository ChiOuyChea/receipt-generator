<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Payment confirmation (Phase 8a): the owner ticks off each payment once the money is seen in
    // the bank app or the cash drawer. Additive: balances never depend on it.
    // Payments recorded before the day this runs are marked confirmed with no person ("before
    // checks started"); that day's payments stay to confirm (decision 4).
    public function up(): void
    {
        Schema::table('agreement_payments', function (Blueprint $table) {
            $table->timestamp('confirmed_at', 6)->nullable()->after('note');
            // Restricted, not set to null: MariaDB allows no check (below) on a column its foreign key
            // can change. Accounts are deactivated, never deleted.
            $table->foreignId('confirmed_by')->nullable()->after('confirmed_at')->constrained('users')->restrictOnDelete();
            // The Today screen lists payments by the day they were recorded.
            $table->index('created_at', 'agreement_payments_created_at_index');
        });

        // The Today timeline reads one day of the agreements log.
        Schema::table('activity_log', function (Blueprint $table) {
            $table->index(['log_name', 'created_at'], 'activity_log_log_name_created_at_index');
        });

        DB::statement('ALTER TABLE agreement_payments ADD CONSTRAINT agreement_payments_confirmed_check CHECK (confirmed_by IS NULL OR confirmed_at IS NOT NULL)');
        // The to-confirm queue and the badge count read only unconfirmed, undeleted rows.
        DB::statement('CREATE INDEX agreement_payments_to_confirm_index ON agreement_payments (confirmed_at, deleted_at, created_at)');

        DB::table('agreement_payments')
            ->whereNull('confirmed_at')
            ->where('created_at', '<', today()->startOfDay()->format('Y-m-d H:i:s.u'))
            ->update(['confirmed_at' => DB::raw('created_at')]);
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS agreement_payments_to_confirm_index ON agreement_payments');
        DB::statement('ALTER TABLE agreement_payments DROP CONSTRAINT IF EXISTS agreement_payments_confirmed_check');

        Schema::table('activity_log', function (Blueprint $table) {
            $table->dropIndex('activity_log_log_name_created_at_index');
        });

        Schema::table('agreement_payments', function (Blueprint $table) {
            $table->dropIndex('agreement_payments_created_at_index');
            $table->dropConstrainedForeignId('confirmed_by');
            $table->dropColumn('confirmed_at');
        });
    }
};
