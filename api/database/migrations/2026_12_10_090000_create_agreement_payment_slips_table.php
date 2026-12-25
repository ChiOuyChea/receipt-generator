<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

return new class extends Migration
{
    // Several transfer slips per payment (a buyer often pays in two or three transfers). Each
    // payment's existing slip moves into the new table as its first slip; nothing is lost.
    public function up(): void
    {
        Schema::create('agreement_payment_slips', function (Blueprint $table) {
            $table->char('id', 36)->primary();
            $table->char('payment_id', 36);
            $table->foreign('payment_id')->references('id')->on('agreement_payments')->cascadeOnDelete();
            $table->string('path');
            $table->unsignedSmallInteger('position');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps(6);

            $table->index(['payment_id', 'position']);
        });

        DB::table('agreement_payments')->whereNotNull('slip_path')->orderBy('id')->each(function (object $payment) {
            DB::table('agreement_payment_slips')->insert([
                'id' => (string) Str::uuid(),
                'payment_id' => $payment->id,
                'path' => $payment->slip_path,
                'position' => 1,
                'created_by' => $payment->updated_by ?? $payment->created_by,
                'created_at' => $payment->updated_at,
                'updated_at' => $payment->updated_at,
            ]);
        });

        Schema::table('agreement_payments', function (Blueprint $table) {
            $table->dropColumn('slip_path');
        });
    }

    // Back to one slip per payment: each payment keeps its first slip. The files of any others
    // stay on disk (they are not deleted by a rollback).
    public function down(): void
    {
        Schema::table('agreement_payments', function (Blueprint $table) {
            $table->string('slip_path')->nullable()->after('note');
        });

        DB::table('agreement_payment_slips')->orderBy('payment_id')->orderBy('position')->get()
            ->unique('payment_id')
            ->each(fn (object $slip) => DB::table('agreement_payments')->where('id', $slip->payment_id)->update(['slip_path' => $slip->path]));

        Schema::dropIfExists('agreement_payment_slips');
    }
};
