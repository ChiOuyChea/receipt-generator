<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    // Buyer cancels (plan-for-review C1): a cancellation the buyer asked for, with the letter, is
    // status "cancelled" with the new close reason "buyer_request". Additive: existing rows and
    // reasons are unchanged.
    public function up(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE agreements DROP CONSTRAINT IF EXISTS agreements_close_reason_check');
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_close_reason_check CHECK (close_reason IS NULL OR close_reason IN ('inactivity', 'buyer_withdrew', 'seller_refund', 'cancelled', 'swapped', 'buyer_request'))");
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            // The old constraint doesn't know the reason: such rows become plain cancellations.
            DB::table('agreements')->where('close_reason', 'buyer_request')->update(['close_reason' => 'cancelled']);
            DB::statement('ALTER TABLE agreements DROP CONSTRAINT IF EXISTS agreements_close_reason_check');
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_close_reason_check CHECK (close_reason IS NULL OR close_reason IN ('inactivity', 'buyer_withdrew', 'seller_refund', 'cancelled', 'swapped'))");
        }
    }
};
