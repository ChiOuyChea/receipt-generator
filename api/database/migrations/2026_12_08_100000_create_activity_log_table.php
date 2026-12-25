<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // spatie/laravel-activitylog's table, with a string subject_id so entries can point at
        // UUID records (agreements, payments) as well as numeric ones (users).
        Schema::create('activity_log', function (Blueprint $table) {
            $table->bigIncrements('id');
            $table->string('log_name')->nullable()->index();
            $table->text('description');
            $table->string('subject_type')->nullable();
            $table->string('subject_id', 36)->nullable();
            $table->string('event')->nullable();
            $table->string('causer_type')->nullable();
            $table->unsignedBigInteger('causer_id')->nullable();
            $table->json('properties')->nullable();
            $table->char('batch_uuid', 36)->nullable();
            $table->timestamps();

            $table->index(['subject_type', 'subject_id'], 'activity_log_subject');
            $table->index(['causer_type', 'causer_id'], 'activity_log_causer');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('activity_log');
    }
};
