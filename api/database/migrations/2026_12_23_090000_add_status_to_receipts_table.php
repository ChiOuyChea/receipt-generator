<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Order Histories (plan-order-histories.md O1): each receipt is an order that is open,
    // completed or cancelled. Additive: receipts saved before this are past sales, so the default
    // makes them completed, with nobody recorded as having changed them.
    public function up(): void
    {
        Schema::table('receipts', function (Blueprint $table) {
            $table->string('status', 20)->default('completed');
            $table->timestamp('status_changed_at')->nullable();
            $table->foreignId('status_changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->index(['status', 'created_at']);
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE receipts ADD CONSTRAINT receipts_status_check CHECK (status IN ('open', 'completed', 'cancelled'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE receipts DROP CONSTRAINT IF EXISTS receipts_status_check');
        }

        Schema::table('receipts', function (Blueprint $table) {
            $table->dropIndex(['status', 'created_at']);
            $table->dropConstrainedForeignId('status_changed_by');
            $table->dropColumn(['status', 'status_changed_at']);
        });
    }
};
