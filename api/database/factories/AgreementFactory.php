<?php

namespace Database\Factories;

use App\Enums\AgreementStatus;
use App\Models\Agreement;
use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Agreement>
 */
class AgreementFactory extends Factory
{
    protected $model = Agreement::class;

    private static int $sequence = 0;

    public function definition(): array
    {
        return [
            'model' => 'iPhone 17 Pro Max 256GB',
            'total_price_cents' => 100000,
            'buyer_name' => fake()->name(),
            'buyer_phone' => '098 765 432',
            'seller_name' => 'ChiOuy',
            'seller_phone' => '017 685 141',
            'delivery_days' => 7,
        ];
    }

    public function configure(): static
    {
        return $this->afterMaking(function (Agreement $agreement) {
            $agreement->number ??= 'AGR-T'.str_pad((string) ++self::$sequence, 4, '0', STR_PAD_LEFT);
            $agreement->status ??= AgreementStatus::Draft;
            $agreement->template_version ??= 1;
            $agreement->created_by ??= User::factory()->create()->id;
        });
    }

    public function active(): static
    {
        return $this->afterMaking(function (Agreement $agreement) {
            $agreement->status = AgreementStatus::Active;
            $agreement->approved_on = today();
        });
    }

    public function status(AgreementStatus $status): static
    {
        return $this->afterMaking(fn (Agreement $agreement) => $agreement->status = $status);
    }
}
