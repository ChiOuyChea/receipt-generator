<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    // Payment schedule (Phase 7c): how often the team expects a payment, every N days, weeks or
    // months. Team only, never printed. Additive: both columns are empty on existing agreements,
    // and the shop default starts empty, so nothing changes until a schedule is set.
    public function up(): void
    {
        Schema::table('agreements', function (Blueprint $table) {
            $table->unsignedSmallInteger('payment_every')->nullable()->after('delivery_days');
            $table->string('payment_unit', 5)->nullable()->after('payment_every');
        });

        Schema::table('shop_settings', function (Blueprint $table) {
            $table->unsignedSmallInteger('default_payment_every')->nullable()->after('default_delivery_days');
            $table->string('default_payment_unit', 5)->nullable()->after('default_payment_every');
        });

        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE agreements ADD CONSTRAINT agreements_payment_schedule CHECK ('.self::check('payment_every', 'payment_unit').')');
            DB::statement('ALTER TABLE shop_settings ADD CONSTRAINT shop_settings_payment_schedule CHECK ('.self::check('default_payment_every', 'default_payment_unit').')');
        }
    }

    public function down(): void
    {
        if (DB::getDriverName() === 'pgsql') {
            DB::statement('ALTER TABLE agreements DROP CONSTRAINT IF EXISTS agreements_payment_schedule');
            DB::statement('ALTER TABLE shop_settings DROP CONSTRAINT IF EXISTS shop_settings_payment_schedule');
        }

        Schema::table('shop_settings', function (Blueprint $table) {
            $table->dropColumn(['default_payment_every', 'default_payment_unit']);
        });

        Schema::table('agreements', function (Blueprint $table) {
            $table->dropColumn(['payment_every', 'payment_unit']);
        });
    }

    /**
     * Both empty, or a unit with a count in its range (as PaymentSchedule::UNITS). Every branch
     * must be true or false, never NULL: a CHECK that comes out NULL lets the row through, so
     * "unit = 'day'" alone would accept a count with no unit.
     */
    private static function check(string $every, string $unit): string
    {
        return "({$every} IS NULL AND {$unit} IS NULL)"
            ." OR ({$every} IS NOT NULL AND {$unit} IS NOT NULL AND ("
            ."({$unit} = 'day' AND {$every} BETWEEN 1 AND 365)"
            ." OR ({$unit} = 'week' AND {$every} BETWEEN 1 AND 52)"
            ." OR ({$unit} = 'month' AND {$every} BETWEEN 1 AND 12)))";
    }
};
