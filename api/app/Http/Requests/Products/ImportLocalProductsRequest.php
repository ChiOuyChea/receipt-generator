<?php

namespace App\Http\Requests\Products;

use App\Models\Product;
use App\Support\Warranty;
use Illuminate\Foundation\Http\FormRequest;

/**
 * A batch of the product list a browser kept before the API (ImportLocalProducts). Multipart form
 * data, because of the photos: products[0][id], products[0][name], products[0][photo]…
 * The app sends a few at a time, so one request stays small.
 */
class ImportLocalProductsRequest extends FormRequest
{
    public const MAX_BATCH = 20;

    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $products = $this->input('products');
        if (! is_array($products)) {
            return;
        }
        foreach ($products as $index => $product) {
            if (! is_array($product)) {
                continue;
            }
            foreach (['name', 'category'] as $field) {
                if (is_string($product[$field] ?? null)) {
                    $products[$index][$field] = Product::tidy($product[$field]);
                }
            }
            // Multipart sends everything as text.
            if (array_key_exists('hidden', $product)) {
                $products[$index]['hidden'] = filter_var($product['hidden'], FILTER_VALIDATE_BOOLEAN);
            }
            foreach (['warranty_value', 'warranty_unit', 'category', 'created_at'] as $field) {
                if (($product[$field] ?? null) === '') {
                    $products[$index][$field] = null;
                }
            }
        }
        $this->merge(['products' => $products]);
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'products' => ['required', 'array', 'max:'.self::MAX_BATCH],
            'products.*' => ['array'],
            'products.*.id' => ['required', 'uuid', 'distinct'],
            'products.*.name' => ['required', 'string', 'max:'.Product::NAME_MAX],
            'products.*.price_cents' => ['required', 'integer', 'min:0', 'max:'.Product::PRICE_MAX_CENTS],
            'products.*.category' => ['nullable', 'string', 'max:'.Product::CATEGORY_MAX],
            ...Warranty::itemRules('products.*.'),
            'products.*.hidden' => ['sometimes', 'boolean'],
            'products.*.created_at' => ['nullable', 'date'],
            // As the product form: no SVG, which can carry scripts.
            'products.*.photo' => ['nullable', 'file', 'image', 'mimes:jpg,jpeg,png,webp', 'max:4096'],
        ];
    }

    /** @return list<array<string, mixed>> the products, each with its uploaded photo (or null) */
    public function products(): array
    {
        $products = [];
        foreach ($this->validated('products') as $index => $product) {
            $products[] = [...$product, 'photo' => $this->file("products.{$index}.photo")];
        }

        return $products;
    }
}
