<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Agreement wording versions made in the app (Phase 6). Version 1 is the built-in text and has
    // no row; published versions start at 2 and are never edited afterwards.
    public function up(): void
    {
        Schema::create('agreement_templates', function (Blueprint $table) {
            $table->unsignedSmallInteger('version')->primary();
            $table->jsonb('content');
            $table->string('note', 500)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('agreement_templates');
    }
};
