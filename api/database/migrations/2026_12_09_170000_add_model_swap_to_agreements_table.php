<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Model swap (clause 5, Phase 6): a new closed status "swapped" and links between the old and
    // the new agreement. Additive: existing rows and statuses are unchanged.
    public function up(): void
    {
        Schema::table('agreements', function (Blueprint $table) {
            $table->foreignUuid('swapped_from_id')->nullable()->after('receipt_id')->constrained('agreements')->nullOnDelete();
            $table->foreignUuid('swapped_to_id')->nullable()->after('swapped_from_id')->constrained('agreements')->nullOnDelete();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE agreements DROP CONSTRAINT IF EXISTS agreements_status_check');
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_status_check CHECK (status IN ('draft', 'active', 'paid', 'terminated', 'refunded', 'cancelled', 'swapped'))");
            DB::statement('ALTER TABLE agreements DROP CONSTRAINT IF EXISTS agreements_close_reason_check');
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_close_reason_check CHECK (close_reason IS NULL OR close_reason IN ('inactivity', 'buyer_withdrew', 'seller_refund', 'cancelled', 'swapped'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE agreements DROP CONSTRAINT IF EXISTS agreements_status_check');
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_status_check CHECK (status IN ('draft', 'active', 'paid', 'terminated', 'refunded', 'cancelled'))");
            DB::statement('ALTER TABLE agreements DROP CONSTRAINT IF EXISTS agreements_close_reason_check');
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_close_reason_check CHECK (close_reason IS NULL OR close_reason IN ('inactivity', 'buyer_withdrew', 'seller_refund', 'cancelled'))");
        }

        Schema::table('agreements', function (Blueprint $table) {
            $table->dropConstrainedForeignId('swapped_to_id');
            $table->dropConstrainedForeignId('swapped_from_id');
        });
    }
};
