<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One transfer-slip photo of a payment. The file is private (local disk) and never changes. */
class AgreementPaymentSlip extends Model
{
    use HasUuids;

    /** Photos per payment, at most. */
    public const MAX_PER_PAYMENT = 5;

    public const DISK = 'local';

    protected $fillable = ['path', 'position', 'created_by'];

    protected $dateFormat = 'Y-m-d H:i:s.u';

    protected function casts(): array
    {
        return ['position' => 'integer'];
    }

    /** @return BelongsTo<AgreementPayment, $this> */
    public function payment(): BelongsTo
    {
        return $this->belongsTo(AgreementPayment::class, 'payment_id');
    }

    /** Same-origin URL for signed-in team members; a slip never changes, so it caches well. */
    public function url(): string
    {
        return route('payments.slips.show', ['payment' => $this->payment_id, 'slip' => $this->id], absolute: false);
    }
}
