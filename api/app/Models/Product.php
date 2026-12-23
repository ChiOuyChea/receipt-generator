<?php

namespace App\Models;

use Database\Factories\ProductFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Normalizer;

/**
 * Something the shop sells, tapped onto receipts instead of typing its name.
 *
 * - The name is unique however it's spelled in capitals and spaces (`name_key`), hidden products
 *   included, so the list never holds two spellings of one product.
 * - Hidden products (`hidden_at`) stay in the list for the owner to restore; nothing is deleted.
 * - The photo is private to the team (local disk), served by GET /products/{id}/photo.
 * - Its sales are the receipt lines linked to it (receipt_items.product_id) on receipts not in the
 *   Trash. A line is linked when it's tapped from the list, and a typed line when its name is the
 *   product's (as it's saved, and when a product gets that name or imports it: linkSales).
 */
class Product extends Model
{
    /** @use HasFactory<ProductFactory> */
    use HasFactory, HasUuids;

    public const PHOTO_DISK = 'local';

    public const NAME_MAX = 255;

    public const CATEGORY_MAX = 40;

    /** 999,999,999.00, the receipt's money limit. */
    public const PRICE_MAX_CENTS = 99_999_999_900;

    /** "Best sellers first" counts the sales of the last 90 days. */
    public const RECENT_DAYS = 90;

    // JavaScript's \s, so the name check matches the app's (src/lib/products.js tidyText).
    private const SPACES = '/[\t\n\x{0B}\f\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}]+/u';

    protected $fillable = ['name', 'price_cents', 'category', 'warranty_value', 'warranty_unit'];

    protected function casts(): array
    {
        return [
            'price_cents' => 'integer',
            'warranty_value' => 'integer',
            'hidden_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::saving(function (Product $product) {
            $product->name = self::tidy($product->name);
            // Only when the name changes: hiding or restoring a product never trips over another
            // product's name (two saved before a key change can share one; see the migrations).
            if ($product->isDirty('name') || blank($product->name_key)) {
                $product->name_key = self::nameKey($product->name);
            }
            $product->category = filled($product->category) ? self::tidy($product->category) : null;
        });
    }

    /** Spaces collapsed and trimmed, in one Unicode form (as the app's tidyText). */
    public static function tidy(?string $text): string
    {
        $text = (string) $text;
        if (class_exists(Normalizer::class)) {
            $text = Normalizer::normalize($text, Normalizer::FORM_C) ?: $text;
        }

        return trim((string) preg_replace(self::SPACES, ' ', $text));
    }

    /**
     * What two names must share to be the same product (as the app's productMatchKey): capitals
     * and spacing aside. A zero-width space counts as a space, and words written in Khmer match
     * however they're separated: a space, a zero-width space (a Khmer keyboard's space bar) or none.
     */
    public static function nameKey(?string $name): string
    {
        $tidy = self::tidy(str_replace("\u{200B}", ' ', (string) $name));

        return mb_strtolower((string) preg_replace('/(\p{Khmer}) (?=\p{Khmer})/u', '$1', $tidy));
    }

    /** The product with this name however it's spelled, hidden ones too. */
    public static function findByName(string $name, ?string $exceptId = null): ?self
    {
        return self::query()
            ->where('name_key', self::nameKey($name))
            ->when($exceptId, fn (Builder $query) => $query->whereKeyNot($exceptId))
            ->first();
    }

    /** An existing category's spelling when this one differs only in capitals, else it tidied. */
    public static function categorySpelling(?string $category, ?string $exceptId = null): ?string
    {
        $tidy = self::tidy($category);
        if ($tidy === '') {
            return null;
        }

        $existing = self::query()
            ->whereNotNull('category')
            ->whereRaw('lower(category) = ?', [mb_strtolower($tidy)])
            ->when($exceptId, fn (Builder $query) => $query->whereKeyNot($exceptId))
            ->orderBy('created_at')
            ->value('category');

        return $existing ?? $tidy;
    }

    /**
     * Adds each product's sales: `sold_quantity` (all time), `recent_quantity` (the last
     * RECENT_DAYS days, today included), `last_sold_on` (the latest receipt date, or null) and
     * `last_sold_at` (when the latest of those receipts was saved: the "Recent" order).
     */
    public function scopeWithSales(Builder $query): void
    {
        $sales = fn () => DB::table('receipt_items')
            ->join('receipts', 'receipts.id', '=', 'receipt_items.receipt_id')
            ->whereNull('receipts.deleted_at')
            // A cancelled order isn't a sale.
            ->where('receipts.status', '<>', Receipt::STATUS_CANCELLED)
            ->whereColumn('receipt_items.product_id', 'products.id');
        $since = today()->subDays(self::RECENT_DAYS - 1)->toDateString();

        $query->select('products.*')
            ->selectSub($sales()->selectRaw('COALESCE(SUM(receipt_items.quantity), 0)'), 'sold_quantity')
            ->selectSub($sales()->where('receipts.issued_on', '>=', $since)->selectRaw('COALESCE(SUM(receipt_items.quantity), 0)'), 'recent_quantity')
            ->selectSub($sales()->selectRaw('MAX(receipts.issued_on)'), 'last_sold_on')
            ->selectSub($sales()->selectRaw('MAX(receipts.created_at)'), 'last_sold_at');
    }

    /** This product read again with its sales (withSales), for a response. */
    public function withSalesLoaded(): self
    {
        return self::query()->withSales()->findOrFail($this->id);
    }

    /**
     * Links the receipt lines that aren't linked yet and are named like any of `$names` (capitals and
     * spaces aside) to this product, so their sales count toward it. Its own name always counts.
     * Lines already linked keep their product. Returns how many were linked.
     *
     * @param  list<string>  $names
     */
    public function linkSales(array $names = []): int
    {
        $keys = collect([$this->name, ...$names])->map(fn ($name) => self::nameKey($name))->filter()->unique()->values()->all();

        return DB::table('receipt_items')->whereNull('product_id')->whereIn('name_key', $keys)->update(['product_id' => $this->id]);
    }

    /**
     * The id of the product (hidden ones too) named like each name, by the name's key:
     * ['clear case' => '019…']. Names no product has are left out.
     *
     * @param  iterable<string>  $names
     * @return array<string, string>
     */
    public static function idsByNameKey(iterable $names): array
    {
        $keys = collect($names)->map(fn ($name) => self::nameKey($name))->filter()->unique()->values();
        if ($keys->isEmpty()) {
            return [];
        }

        return self::query()->whereIn('name_key', $keys->all())->pluck('id', 'name_key')->all();
    }

    public function isHidden(): bool
    {
        return $this->hidden_at !== null;
    }

    /**
     * Same-origin URL for signed-in team members. It changes with the photo, so the browser can keep
     * a photo for a day and still shows a new one at once.
     */
    public function photoUrl(): ?string
    {
        if (! $this->photo_path) {
            return null;
        }

        return route('products.photo', ['product' => $this->id, 'v' => substr(md5($this->photo_path), 0, 10)], absolute: false);
    }
}
