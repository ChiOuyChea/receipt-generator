<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

/**
 * Race-free sequences ("receipt:20261208", "agreement"), one row per key in number_counters.
 */
final class Counters
{
    /**
     * Takes the next value (1, 2, 3, …). Call inside the transaction that saves the record, so a
     * failed save gives the value back.
     */
    public static function next(string $key): int
    {
        return (int) DB::selectOne(
            'INSERT INTO number_counters (key, last_value, updated_at) VALUES (?, 1, now())
             ON CONFLICT (key) DO UPDATE SET last_value = number_counters.last_value + 1, updated_at = now()
             RETURNING last_value',
            [$key],
        )->last_value;
    }

    /** The last value taken (0 if none yet). */
    public static function current(string $key): int
    {
        return (int) DB::table('number_counters')->where('key', $key)->value('last_value');
    }
}
