<?php

namespace App\Support;

/**
 * The receipt page's arithmetic, done exactly:
 * subtotal = Σ quantity × unit price; final = fixed total, or subtotal + delivery fee − discount.
 */
final class ReceiptTotals
{
    /**
     * @param  iterable<array{quantity: string, unit_price_cents: int}>  $items
     * @return array{subtotal_cents: int, total_quantity: string, final_total_cents: int}
     */
    public static function calculate(iterable $items, int $deliveryFeeCents, int $discountCents, ?int $fixedTotalCents): array
    {
        $subtotal = '0';
        $quantity = '0';

        foreach ($items as $item) {
            $subtotal = bcadd($subtotal, bcmul($item['quantity'], (string) $item['unit_price_cents'], 3), 3);
            $quantity = bcadd($quantity, $item['quantity'], 3);
        }

        $subtotalCents = (int) Money::roundHalfUp($subtotal);

        return [
            'subtotal_cents' => $subtotalCents,
            'total_quantity' => $quantity,
            'final_total_cents' => $fixedTotalCents ?? ($subtotalCents + $deliveryFeeCents - $discountCents),
        ];
    }
}
