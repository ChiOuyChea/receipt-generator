<?php

namespace App\Support;

use App\Models\ShopSetting;

/**
 * Agreement numbers: AGR-0001, AGR-0002, … (prefix from shop settings). Taken when the draft is
 * created (decision 17), so a draft can be shared with its number. Deleted drafts leave gaps.
 */
final class AgreementNumbers
{
    public function allocate(): string
    {
        $sequence = Counters::next('agreement');

        return ShopSetting::current()->agreement_number_prefix.'-'.str_pad((string) $sequence, 4, '0', STR_PAD_LEFT);
    }
}
