<?php

namespace App\Models;

use App\Enums\AgreementStatus;
use App\Support\AgreementLifecycle;
use Carbon\CarbonInterface;
use Database\Factories\AgreementFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Spatie\Activitylog\Models\Activity;

class Agreement extends Model
{
    /** @use HasFactory<AgreementFactory> */
    use HasFactory, HasUuids, SoftDeletes;

    /** Fields the person fills in; the rest are set by actions. The payment schedule is team only. */
    public const CONTENT_FIELDS = [
        'title', 'title_is_custom', 'model', 'total_price_cents', 'buyer_name', 'buyer_phone',
        'seller_name', 'seller_phone', 'delivery_days', 'internal_note', 'payment_every', 'payment_unit',
    ];

    /** Fields printed on the document, all required to approve (plan §3.2). */
    public const REQUIRED_TO_APPROVE = [
        'title', 'model', 'total_price', 'buyer_name', 'buyer_phone', 'seller_name', 'seller_phone', 'delivery_days',
    ];

    public const PHONE_PATTERN = '/^[0-9+\-\s]{8,20}$/';

    /** close_reason of a cancellation the buyer asked for, which comes with the cancellation letter. */
    public const BUYER_REQUEST = 'buyer_request';

    protected $fillable = self::CONTENT_FIELDS;

    protected function casts(): array
    {
        return [
            'status' => AgreementStatus::class,
            'title_is_custom' => 'boolean',
            'total_price_cents' => 'integer',
            'delivery_days' => 'integer',
            'payment_every' => 'integer',
            'template_version' => 'integer',
            'lock_version' => 'integer',
            'approved_on' => 'date',
            'paid_in_full_on' => 'date',
            'handed_over_on' => 'date',
            'reminder_sent_on' => 'date',
            'buyer_replied_on' => 'date',
            'closed_on' => 'date',
            'share_enabled' => 'boolean',
        ];
    }

    protected static function booted(): void
    {
        // Keep the derived columns in step: the title follows the model until it's edited, and a
        // digits-only copy of the buyer's phone makes search work however it was typed.
        static::saving(function (Agreement $agreement) {
            if (! $agreement->title_is_custom) {
                $agreement->title = $agreement->model;
            }
            $agreement->buyer_phone_normalized = self::normalizePhone($agreement->buyer_phone);
        });
    }

    public static function normalizePhone(?string $phone): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $phone);

        return $digits === '' ? null : $digits;
    }

    /** @return BelongsTo<User, $this> */
    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** @return BelongsTo<User, $this> */
    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    /** @return BelongsTo<User, $this> */
    public function editor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'updated_by');
    }

    /** @return BelongsTo<User, $this> */
    public function handoverUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'handed_over_by');
    }

    /**
     * The receipt made at hand-over (it carries the delivery fee), if any.
     *
     * @return BelongsTo<Receipt, $this>
     */
    public function receipt(): BelongsTo
    {
        return $this->belongsTo(Receipt::class);
    }

    /** @return BelongsTo<Agreement, $this> */
    public function swappedFrom(): BelongsTo
    {
        return $this->belongsTo(Agreement::class, 'swapped_from_id')->withTrashed();
    }

    /** @return BelongsTo<Agreement, $this> */
    public function swappedTo(): BelongsTo
    {
        return $this->belongsTo(Agreement::class, 'swapped_to_id')->withTrashed();
    }

    /**
     * The activity entry of the latest "buyer cancels": it holds the letter's frozen values.
     *
     * @return MorphOne<Activity, $this>
     */
    public function buyerCancellation(): MorphOne
    {
        return $this->morphOne(Activity::class, 'subject')
            ->ofMany(['id' => 'max'], fn ($query) => $query->where('event', 'buyer_cancelled'));
    }

    /** Cancelled at the buyer's request (with a letter), as opposed to a draft or unpaid cancel. */
    public function isBuyerCancelled(): bool
    {
        return $this->status === AgreementStatus::Cancelled && $this->close_reason === self::BUYER_REQUEST;
    }

    /** @return HasMany<AgreementPayment, $this> */
    public function payments(): HasMany
    {
        return $this->hasMany(AgreementPayment::class);
    }

    /**
     * Totals for lists in one query (no per-row lookups): sum, count and last date of payments.
     *
     * @param  Builder<Agreement>  $query
     */
    public function scopeWithBalance(Builder $query): void
    {
        $query->withSum('payments as total_paid_cents', 'amount_cents')
            ->withCount('payments')
            ->withMax('payments as last_payment_on', 'paid_on');
    }

    /** The same totals for one agreement that's already loaded. */
    public function loadBalance(): static
    {
        return $this->loadSum('payments as total_paid_cents', 'amount_cents')
            ->loadCount('payments')
            ->loadMax('payments as last_payment_on', 'paid_on');
    }

    public function totalPaidCents(): int
    {
        return (int) (array_key_exists('total_paid_cents', $this->attributes) ? $this->attributes['total_paid_cents'] : $this->payments()->sum('amount_cents'));
    }

    public function paymentCount(): int
    {
        return (int) (array_key_exists('payments_count', $this->attributes) ? $this->attributes['payments_count'] : $this->payments()->count());
    }

    /** Whole percent paid, rounded down so 99.6% never shows as 100%. */
    public function progressPercent(): int
    {
        return $this->total_price_cents > 0 ? (int) min(100, intdiv($this->totalPaidCents() * 100, $this->total_price_cents)) : 0;
    }

    public function lastPaymentOn(): ?string
    {
        $value = array_key_exists('last_payment_on', $this->attributes) ? $this->attributes['last_payment_on'] : $this->payments()->max('paid_on');

        return $value ? substr((string) $value, 0, 10) : null;
    }

    /**
     * Agreements with this attention flag ('any' for at least one), see AgreementLifecycle.
     *
     * @param  Builder<Agreement>  $query
     */
    public function scopeNeedsAttention(Builder $query, string $flag = 'any'): void
    {
        AgreementLifecycle::scope($query, $flag);
    }

    public function remainingCents(): int
    {
        return max(0, (int) $this->total_price_cents - $this->totalPaidCents());
    }

    /** Clause 2: delivery is due `delivery_days` after the agreement is paid in full. */
    public function deliveryDueOn(): ?CarbonInterface
    {
        return $this->paid_in_full_on && $this->delivery_days ? $this->paid_in_full_on->copy()->addDays($this->delivery_days) : null;
    }

    /**
     * Fields still needed before this agreement can be approved, in document order.
     *
     * @return list<string>
     */
    public function missingFields(): array
    {
        $checks = [
            'title' => filled($this->title),
            'model' => filled($this->model),
            'total_price' => $this->total_price_cents !== null && $this->total_price_cents > 0,
            'buyer_name' => filled($this->buyer_name),
            'buyer_phone' => self::isValidPhone($this->buyer_phone),
            'seller_name' => filled($this->seller_name),
            'seller_phone' => self::isValidPhone($this->seller_phone),
            'delivery_days' => $this->delivery_days !== null && $this->delivery_days >= 1 && $this->delivery_days <= 365,
        ];

        return array_keys(array_filter($checks, fn (bool $ok) => ! $ok));
    }

    public static function isValidPhone(?string $phone): bool
    {
        return $phone !== null
            && preg_match(self::PHONE_PATTERN, trim($phone)) === 1
            && strlen((string) self::normalizePhone($phone)) >= 8;
    }

    /**
     * Number, title, model, buyer name or buyer phone ("contains", case-insensitive).
     *
     * @param  Builder<Agreement>  $query
     */
    public function scopeSearch(Builder $query, ?string $term): void
    {
        $term = trim((string) $term);
        if ($term === '') {
            return;
        }

        $like = '%'.addcslashes($term, '\\%_').'%';
        // Only a term that looks like a phone number ("012 345", "+855-12") is matched against
        // phone digits; otherwise "AGR-0001" would also find phones containing "0001".
        $digits = preg_match('/^[0-9+\-\s]+$/', $term) ? self::normalizePhone($term) : null;

        $query->where(function (Builder $q) use ($like, $digits) {
            $q->where('number', 'ilike', $like)
                ->orWhere('title', 'ilike', $like)
                ->orWhere('model', 'ilike', $like)
                ->orWhere('buyer_name', 'ilike', $like);

            if ($digits !== null && strlen($digits) >= 3) {
                $q->orWhere('buyer_phone_normalized', 'like', '%'.$digits.'%');
            }
        });
    }
}
