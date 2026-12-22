<?php

namespace App\Http\Requests\Products;

use App\Models\Product;
use App\Support\Warranty;
use Illuminate\Foundation\Http\FormRequest;

/**
 * POST /products/import: names from past receipts joining the product list.
 *
 *   products: [{ name, price_cents, category?, warranty_value?, warranty_unit?, names? }]
 *     New products, without a photo ("Needs photo"). `names`: other spellings whose past sales
 *     count toward it ("iPhone15 128" for "iPhone 15 128GB").
 *   links: [{ product_id, names }]
 *     Past sales of these names counted toward a product already in the list.
 */
class ImportProductsRequest extends FormRequest
{
    public const MAX_PRODUCTS = 500;

    public const MAX_NAMES = 50;

    public function authorize(): bool
    {
        return true;
    }

    /** @return array<string, mixed> */
    public function rules(): array
    {
        return [
            'products' => ['present', 'array', 'max:'.self::MAX_PRODUCTS],
            'products.*' => ['array'],
            'products.*.name' => ['required', 'string', 'max:'.Product::NAME_MAX],
            'products.*.price_cents' => ['required', 'integer', 'min:0', 'max:'.Product::PRICE_MAX_CENTS],
            'products.*.category' => ['nullable', 'string', 'max:'.Product::CATEGORY_MAX],
            ...Warranty::itemRules('products.*.'),
            'products.*.names' => ['sometimes', 'array', 'max:'.self::MAX_NAMES],
            'products.*.names.*' => ['string', 'max:'.Product::NAME_MAX],
            'links' => ['sometimes', 'array', 'max:'.self::MAX_PRODUCTS],
            'links.*' => ['array'],
            'links.*.product_id' => ['required', 'uuid', 'exists:products,id'],
            'links.*.names' => ['required', 'array', 'min:1', 'max:'.self::MAX_NAMES],
            'links.*.names.*' => ['string', 'max:'.Product::NAME_MAX],
        ];
    }

    /**
     * The new products, cleaned as ProductRequest::productData, each with its other spellings.
     *
     * @return list<array{fields: array<string, mixed>, names: list<string>}>
     */
    public function newProducts(): array
    {
        return collect($this->validated('products'))->map(fn (array $product) => [
            'fields' => [
                'name' => $product['name'],
                'price_cents' => (int) $product['price_cents'],
                'category' => filled($product['category'] ?? null) ? $product['category'] : null,
                'warranty_value' => isset($product['warranty_value']) ? (int) $product['warranty_value'] : null,
                'warranty_unit' => $product['warranty_unit'] ?? null,
            ],
            'names' => array_values($product['names'] ?? []),
        ])->all();
    }

    /** @return list<array{product_id: string, names: list<string>}> */
    public function links(): array
    {
        return collect($this->validated('links') ?? [])->map(fn (array $link) => [
            'product_id' => strtolower($link['product_id']),
            'names' => array_values($link['names']),
        ])->all();
    }
}
