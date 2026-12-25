<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/**
 * The one-time move from PostgreSQL to MariaDB: copies every record into a freshly migrated,
 * empty MariaDB database, then reads both back and compares them value by value. PostgreSQL is
 * opened read-only. All or nothing: anything that differs undoes the whole copy.
 *
 * Uploaded files (storage/app/private) are not in the database and are copied separately.
 */
class CopyFromPostgres extends Command
{
    protected $signature = 'app:copy-from-postgres';

    protected $description = 'Copy all records from the old PostgreSQL database (PG_* in .env) into this empty one';

    /** Not copied: sign-ins (everyone signs in again), caches, queues and Laravel's own list. */
    private const SKIPPED = ['sessions', 'cache', 'cache_locks', 'jobs', 'job_batches', 'failed_jobs', 'migrations', 'personal_access_tokens'];

    private const CHUNK = 200;

    public function handle(): int
    {
        $from = DB::connection('pgsql');
        $to = DB::connection();
        if ($to->getDriverName() !== 'mariadb') {
            $this->error('DB_CONNECTION must be mariadb.');

            return self::FAILURE;
        }
        $from->statement('set session characteristics as transaction read only');
        $from->statement("set time zone 'UTC'");

        $tables = $this->tables($from, $to);
        if ($tables === null) {
            return self::FAILURE;
        }

        $this->line("From {$from->getDatabaseName()} (PostgreSQL) to {$to->getDatabaseName()} (MariaDB)");
        // One snapshot of the source for the copy and the comparison, even if the app is in use.
        $from->statement('begin isolation level repeatable read read only');
        // Receipts and agreements point at each other, so links are checked by the comparison.
        $to->statement('set foreign_key_checks = 0');

        try {
            $rows = $to->transaction(function () use ($from, $to, $tables) {
                $to->table('shop_settings')->delete();
                $report = [];
                foreach ($tables as $table => $columns) {
                    $this->copy($from, $to, $table, $columns);
                    $report[] = [$table, $this->compare($from, $to, $table, $columns)];
                }

                return $report;
            });
        } catch (RuntimeException $exception) {
            $this->error($exception->getMessage());
            $this->error('Nothing was copied.');

            return self::FAILURE;
        } finally {
            $to->statement('set foreign_key_checks = 1');
            $from->statement('rollback');
        }

        $this->table(['Table', 'Rows copied, all identical'], $rows);
        $this->info('Done. Now copy storage/app/private (photos, slips and the logo).');

        return self::SUCCESS;
    }

    /**
     * The tables to copy with their columns, or null (with the reason shown) when the copy can't start.
     *
     * @return array<string, list<string>>|null
     */
    private function tables(Connection $from, Connection $to): ?array
    {
        $names = fn (Connection $db) => collect(Schema::connection($db->getName())->getTables($db->getDriverName() === 'pgsql' ? 'public' : $db->getDatabaseName()))
            ->pluck('name')->sort()->values();
        $migrations = fn (Connection $db) => $db->table('migrations')->orderBy('migration')->pluck('migration')->sort()->values()->all();

        if ($names($from)->all() !== $names($to)->all() || $migrations($from) !== $migrations($to)) {
            $this->error('The two databases are not on the same version. Run the migrations on both first.');

            return null;
        }

        $tables = [];
        foreach ($names($from)->diff(self::SKIPPED) as $table) {
            $columns = collect(Schema::connection($from->getName())->getColumnListing($table))->sort()->values()->all();
            if ($columns !== collect(Schema::connection($to->getName())->getColumnListing($table))->sort()->values()->all()) {
                $this->error("The columns of {$table} differ.");

                return null;
            }
            // A new database already has its one shop row, which the copy replaces.
            if ($table !== 'shop_settings' && $to->table($table)->exists()) {
                $this->error("{$to->getDatabaseName()} is not empty ({$table} has rows). Nothing was changed.");

                return null;
            }
            $tables[$table] = $columns;
        }

        return $tables;
    }

    /** @param  list<string>  $columns */
    private function copy(Connection $from, Connection $to, string $table, array $columns): void
    {
        $from->table($table)->orderBy($this->key($table))->select($columns)->chunk(self::CHUNK, function ($rows) use ($to, $table) {
            $to->table($table)->insert($rows->map(fn (object $row) => array_map(
                fn (mixed $value) => is_bool($value) ? (int) $value : $value,
                (array) $row,
            ))->all());
        });
    }

    /**
     * Reads the table back from both and answers how many rows it has; throws at the first difference.
     *
     * @param  list<string>  $columns
     */
    private function compare(Connection $from, Connection $to, string $table, array $columns): int
    {
        $key = $this->key($table);
        $read = fn (Connection $db) => $db->table($table)->select($columns)->get()->keyBy($key);
        $old = $read($from);
        $new = $read($to);
        if ($old->count() !== $new->count()) {
            throw new RuntimeException("{$table}: {$old->count()} rows became {$new->count()}.");
        }

        foreach ($old as $id => $row) {
            foreach ($columns as $column) {
                if (! $new->has($id) || $this->plain($row->{$column}) !== $this->plain($new[$id]->{$column})) {
                    throw new RuntimeException("{$table} {$id}: {$column} differs.");
                }
            }
        }

        return $old->count();
    }

    /** A value as both databases can write it: true as 1, times without trailing zeros. */
    private function plain(mixed $value): mixed
    {
        if ($value === null) {
            return null;
        }
        $text = is_bool($value) ? (string) (int) $value : (string) $value;
        if (preg_match('/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d+$/', $text)) {
            return rtrim(rtrim($text, '0'), '.');
        }

        return $text;
    }

    private function key(string $table): string
    {
        return ['number_counters' => 'key', 'agreement_templates' => 'version'][$table] ?? 'id';
    }
}
