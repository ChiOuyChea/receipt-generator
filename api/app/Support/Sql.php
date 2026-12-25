<?php

namespace App\Support;

/**
 * MariaDB SQL used in more than one place.
 */
final class Sql
{
    /** Earlier than any date saved; stands in for "no date" while dates are compared. */
    private const NO_DATE = "date '1000-01-01'";

    /**
     * The latest of these date expressions, ignoring the empty ones; null when all are empty.
     * (MariaDB's GREATEST answers null as soon as one of its values is null.)
     */
    public static function latestDate(string ...$dates): string
    {
        $filled = array_map(fn (string $date) => "coalesce({$date}, ".self::NO_DATE.')', $dates);

        return 'nullif(greatest('.implode(', ', $filled).'), '.self::NO_DATE.')';
    }

    /**
     * "Column is like ?" whatever the capitals. Columns compare exactly (the *_bin collation), so
     * searches ask for this by name. Bind the pattern with `\`, `%` and `_` escaped.
     */
    public static function like(string $column): string
    {
        return "lower({$column}) like lower(?)";
    }

    /** Sorts text as people read it (capitals and small letters together), then exactly. */
    public static function alphabetical(string $column): string
    {
        return "{$column} collate utf8mb4_unicode_ci, {$column}";
    }

    /** Ascending with empty values last; MariaDB puts them first. */
    public static function nullsLast(string $expression): string
    {
        return "({$expression}) is null, {$expression} asc";
    }
}
