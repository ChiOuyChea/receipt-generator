<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Installment agreements (plan §3, §4.4). Columns for later phases (payments, hand-over,
        // reminders, closing, buyer link) are created now so the table doesn't churn.
        Schema::create('agreements', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->string('number', 30)->unique();
            $table->string('status', 20)->default('draft');
            $table->unsignedSmallInteger('template_version')->default(1);

            $table->string('title', 120)->nullable();
            $table->boolean('title_is_custom')->default(false);
            $table->string('model', 120)->nullable();
            $table->bigInteger('total_price_cents')->nullable();
            $table->string('buyer_name', 120)->nullable();
            $table->string('buyer_phone', 30)->nullable();
            $table->string('buyer_phone_normalized', 30)->nullable()->index();
            $table->string('seller_name', 120)->nullable();
            $table->string('seller_phone', 30)->nullable();
            $table->unsignedSmallInteger('delivery_days')->nullable();
            $table->text('internal_note')->nullable();

            $table->date('approved_on')->nullable();
            $table->foreignId('approved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->date('paid_in_full_on')->nullable();
            $table->date('handed_over_on')->nullable();
            $table->foreignId('handed_over_by')->nullable()->constrained('users')->nullOnDelete();
            $table->date('reminder_sent_on')->nullable();
            $table->date('buyer_replied_on')->nullable();
            $table->date('closed_on')->nullable();
            $table->string('close_reason', 30)->nullable();
            $table->text('close_note')->nullable();
            $table->bigInteger('refund_amount_cents')->nullable();
            $table->foreignUuid('receipt_id')->nullable()->constrained('receipts')->nullOnDelete();
            $table->string('share_token', 64)->nullable()->unique();
            $table->boolean('share_enabled')->default(false);

            $table->unsignedInteger('lock_version')->default(1);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();

            $table->index(['status', 'deleted_at']);
            $table->index(['updated_at', 'id']);
        });

        Schema::table('receipts', function (Blueprint $table) {
            $table->foreign('agreement_id')->references('id')->on('agreements')->nullOnDelete();
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_status_check CHECK (status IN ('draft', 'active', 'paid', 'terminated', 'refunded', 'cancelled'))");
            DB::statement("ALTER TABLE agreements ADD CONSTRAINT agreements_close_reason_check CHECK (close_reason IS NULL OR close_reason IN ('inactivity', 'buyer_withdrew', 'seller_refund', 'cancelled'))");
            DB::statement('ALTER TABLE agreements ADD CONSTRAINT agreements_price_check CHECK (total_price_cents IS NULL OR total_price_cents >= 0)');
            DB::statement('ALTER TABLE agreements ADD CONSTRAINT agreements_delivery_days_check CHECK (delivery_days IS NULL OR delivery_days BETWEEN 1 AND 365)');
            DB::statement('CREATE INDEX agreements_search_trgm ON agreements USING gin (number gin_trgm_ops, title gin_trgm_ops, model gin_trgm_ops, buyer_name gin_trgm_ops)');
        }
    }

    public function down(): void
    {
        Schema::table('receipts', function (Blueprint $table) {
            $table->dropForeign(['agreement_id']);
        });
        Schema::dropIfExists('agreements');
    }
};
