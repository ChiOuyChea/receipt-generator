<?php

namespace App\Actions\Products;

use App\Models\Product;
use App\Models\User;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Moves the product list a browser kept before the API (plan P5, with the receipts of the same move).
 *
 * Each product keeps its browser id, so the receipts moved next still point at it. Running the
 * move again is safe:
 * - **skipped:** a product with that id is here already (moved before).
 * - **matched:** another product has the same name (capitals and spaces aside). Nothing new is
 *   made; the browser's id maps to that product, and a missing photo is filled in from this one.
 * - **created:** a new product, hidden if it was hidden in the browser, with its photo if it had
 *   one (without, it shows as "Needs photo"). Past lines of its name count as its sales.
 * One product that fails never stops the rest.
 */
class ImportLocalProducts
{
    /**
     * @param  list<array<string, mixed>>  $products  validated, see ImportLocalProductsRequest
     * @return array{created: int, matched: int, skipped: int, failed: list<array{id: string, name: string, message: string}>, ids: array<string, string>}
     */
    public function handle(User $user, array $products): array
    {
        $result = ['created' => 0, 'matched' => 0, 'skipped' => 0, 'failed' => [], 'ids' => []];

        foreach ($products as $product) {
            $id = (string) $product['id'];
            $photo = $product['photo'] ?? null;

            try {
                [$outcome, $serverId] = $this->importOne($user, $product, $photo instanceof UploadedFile ? $photo : null);
            } catch (UniqueConstraintViolationException) {
                // The same id or name arrived at once from somewhere else: settle it as a rerun would.
                [$outcome, $serverId] = $this->existing($id, (string) $product['name']) ?? ['failed', null];
            } catch (Throwable $exception) {
                report($exception);
                [$outcome, $serverId] = ['failed', null];
            }

            if ($outcome === 'failed') {
                $result['failed'][] = ['id' => $id, 'name' => (string) $product['name'], 'message' => 'Could not be imported.'];

                continue;
            }
            $result[$outcome]++;
            $result['ids'][$id] = $serverId;
        }

        return $result;
    }

    /**
     * @param  array<string, mixed>  $data
     * @return array{0: string, 1: string}
     */
    private function importOne(User $user, array $data, ?UploadedFile $photo): array
    {
        if ($found = $this->existing((string) $data['id'], (string) $data['name'])) {
            if ($found[0] === 'matched' && $photo) {
                $this->fillMissingPhoto(Product::query()->findOrFail($found[1]), $user, $photo);
            }

            return $found;
        }

        $path = $photo?->store('products', Product::PHOTO_DISK) ?: null;
        try {
            DB::transaction(function () use ($user, $data, $path) {
                $product = new Product([
                    'name' => $data['name'],
                    'price_cents' => (int) $data['price_cents'],
                    'warranty_value' => isset($data['warranty_value']) ? (int) $data['warranty_value'] : null,
                    'warranty_unit' => $data['warranty_unit'] ?? null,
                ]);
                $product->id = (string) $data['id'];
                $product->category = Product::categorySpelling($data['category'] ?? null);
                $product->photo_path = $path;
                $product->hidden_at = ! empty($data['hidden']) ? now() : null;
                $product->created_by = $user->id;
                $product->updated_by = $user->id;
                $product->created_at = $this->pastTime($data['created_at'] ?? null) ?? now();
                $product->updated_at = now();
                $product->save();
                $product->linkSales();
            });
        } catch (Throwable $exception) {
            if ($path) {
                Storage::disk(Product::PHOTO_DISK)->delete($path);
            }
            throw $exception;
        }

        return ['created', (string) $data['id']];
    }

    /** ['skipped', id] when this id is here, ['matched', id] when the name is; null otherwise. */
    private function existing(string $id, string $name): ?array
    {
        if (Product::query()->whereKey($id)->exists()) {
            return ['skipped', $id];
        }
        $clash = Product::findByName($name);

        return $clash ? ['matched', $clash->id] : null;
    }

    private function fillMissingPhoto(Product $product, User $user, UploadedFile $photo): void
    {
        if ($product->photo_path) {
            return;
        }
        $path = $photo->store('products', Product::PHOTO_DISK);
        $saved = Product::query()->whereKey($product->id)->whereNull('photo_path')
            ->update(['photo_path' => $path, 'updated_by' => $user->id, 'updated_at' => now()]);
        if (! $saved) {
            Storage::disk(Product::PHOTO_DISK)->delete($path);
        }
    }

    /**
     * The browser's own time, unless it is missing or in the future. Timestamps are stored without
     * a zone, in the shop's timezone, so it is converted first ("03:00Z" is 10:00 in Phnom Penh).
     */
    private function pastTime(mixed $value): ?Carbon
    {
        if (! is_string($value) || $value === '') {
            return null;
        }
        try {
            $time = Carbon::parse($value)->setTimezone(config('app.timezone'));
        } catch (Throwable) {
            return null;
        }

        return $time->isFuture() ? null : $time;
    }
}
