<?php

namespace App\Http\Requests\Products;

use App\Models\Product;
use App\Support\Warranty;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * Add or edit a product: the app's product form (src/lib/products.js validateProductDraft).
 *
 * - Sent as multipart form data, because of the photo. An edit is POSTed with `_method=PUT`, as PHP
 *   reads files only from POST requests.
 * - A new product needs a photo. An edit may bring one, which replaces the current one.
 * - The name's clash with another product is checked by the controller (409 `duplicate-name`).
 */
class ProductRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $tidy = [];
        foreach (['name', 'category'] as $field) {
            if (is_string($this->input($field))) {
                $tidy[$field] = Product::tidy($this->input($field));
            }
        }
        $this->merge($tidy);
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        $creating = $this->isMethod('post');
        $unit = $this->input('warranty_unit');
        $maxCount = is_string($unit) && isset(Warranty::UNITS[$unit]) ? Warranty::UNITS[$unit] : max(Warranty::UNITS);

        return [
            'name' => ['required', 'string', 'max:'.Product::NAME_MAX],
            'price_cents' => ['required', 'integer', 'min:0', 'max:'.Product::PRICE_MAX_CENTS],
            'category' => ['nullable', 'string', 'max:'.Product::CATEGORY_MAX],
            // Both or neither: null and null is no default warranty.
            'warranty_value' => ['nullable', 'integer', 'required_with:warranty_unit', 'min:1', "max:{$maxCount}"],
            'warranty_unit' => ['nullable', 'string', Rule::in(array_keys(Warranty::UNITS)), 'required_with:warranty_value'],
            // No SVG: it can carry scripts. The app shrinks photos to 800px, around 300 KB, first.
            'photo' => [$creating ? 'required' : 'nullable', 'file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:4096'],
        ];
    }

    /** @return array{name: string, price_cents: int, category: string|null, warranty_value: int|null, warranty_unit: string|null} */
    public function productData(): array
    {
        $data = $this->validated();

        return [
            'name' => $data['name'],
            'price_cents' => (int) $data['price_cents'],
            'category' => filled($data['category'] ?? null) ? $data['category'] : null,
            'warranty_value' => isset($data['warranty_value']) ? (int) $data['warranty_value'] : null,
            'warranty_unit' => $data['warranty_unit'] ?? null,
        ];
    }
}
