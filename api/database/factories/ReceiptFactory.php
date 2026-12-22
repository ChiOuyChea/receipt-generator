<?php

namespace Database\Factories;

use App\Models\Receipt;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Receipt>
 */
class ReceiptFactory extends Factory
{
    protected $model = Receipt::class;

    public function definition(): array
    {
        return [
            'receipt_number' => 'ChiOuy-'.now()->format('Ymd'),
            'issued_on' => today(),
            'template_type' => 'standard',
            'customer_name' => fake()->name(),
            'phone' => fake()->numerify('0## ### ###'),
            'delivery_address' => fake()->city(),
            'delivery_service' => 'vireakbutham',
            'delivery_fee_cents' => 200,
            'discount_cents' => 0,
            'subtotal_cents' => 1000,
            'total_quantity' => '1.000',
            'final_total_cents' => 1200,
        ];
    }

    public function configure(): static
    {
        return $this->afterMaking(function (Receipt $receipt) {
            $receipt->origin ??= Receipt::ORIGIN_APP;
            $receipt->created_by ??= User::factory()->create()->id;
        })->afterCreating(function (Receipt $receipt) {
            if ($receipt->items()->doesntExist()) {
                $receipt->items()->create(['position' => 0, 'name' => 'Phone case', 'quantity' => '1.000', 'unit_price_cents' => 1000]);
            }
        });
    }
}
