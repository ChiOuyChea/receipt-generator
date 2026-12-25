<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // Sequence per key: "receipt:20261208" (one per day), later "agreement".
        // Incremented atomically (INSERT … ON DUPLICATE KEY UPDATE … RETURNING), so concurrent
        // creates can never get the same number.
        Schema::create('number_counters', function (Blueprint $table) {
            $table->string('key', 40)->primary();
            $table->unsignedBigInteger('last_value')->default(0);
            $table->timestamp('updated_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('number_counters');
    }
};
