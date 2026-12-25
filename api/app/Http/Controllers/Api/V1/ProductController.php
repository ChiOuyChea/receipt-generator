<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Products\ProductRequest;
use App\Http\Resources\ProductResource;
use App\Models\Product;
use App\Support\Sql;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

/**
 * The shop's product list. Owner and staff add and edit products; only the owner hides or restores
 * one (route group `can:products.hide`). Nothing is ever deleted: receipts may point at a product.
 * Every product comes with its sales (Product::withSales). A product that gets a name (added or
 * renamed) takes the past lines of that name that weren't linked yet (Product::linkSales).
 */
class ProductController extends Controller
{
    /** Every product, hidden ones too (the app filters), A to Z. A shop has hundreds at most. */
    public function index(): AnonymousResourceCollection
    {
        return ProductResource::collection(Product::query()->withSales()->orderByRaw(Sql::alphabetical('name_key'))->get());
    }

    /** 201 with the product; 409 `duplicate-name` with the product that has the name. */
    public function store(ProductRequest $request): JsonResponse
    {
        $data = $request->productData();
        if ($clash = Product::findByName($data['name'])) {
            return $this->duplicate($clash);
        }

        $path = $request->file('photo')->store('products', Product::PHOTO_DISK);

        try {
            $product = DB::transaction(function () use ($request, $data, $path) {
                $product = new Product($data);
                $product->category = Product::categorySpelling($data['category']);
                $product->photo_path = $path;
                $product->created_by = $request->user()->id;
                $product->updated_by = $request->user()->id;
                $product->save();
                $product->linkSales();

                return $product;
            });
        } catch (UniqueConstraintViolationException $exception) {
            // The same name arrived twice at once; the other request saved it.
            Storage::disk(Product::PHOTO_DISK)->delete($path);

            return $this->duplicate(Product::findByName($data['name']) ?? throw $exception);
        } catch (Throwable $exception) {
            Storage::disk(Product::PHOTO_DISK)->delete($path);
            throw $exception;
        }

        return (new ProductResource($product->withSalesLoaded()))->response()->setStatusCode(201);
    }

    /** A new photo replaces the current one, which is then deleted. */
    public function update(ProductRequest $request, Product $product): JsonResponse
    {
        $data = $request->productData();
        if ($clash = Product::findByName($data['name'], $product->id)) {
            return $this->duplicate($clash);
        }

        $previous = $product->photo_path;
        $path = $request->hasFile('photo') ? $request->file('photo')->store('products', Product::PHOTO_DISK) : null;

        try {
            DB::transaction(function () use ($request, $product, $data, $path) {
                $previousKey = $product->name_key;
                $product->fill($data);
                $product->category = Product::categorySpelling($data['category'], $product->id);
                if ($path) {
                    $product->photo_path = $path;
                }
                $product->updated_by = $request->user()->id;
                $product->save();
                if ($product->name_key !== $previousKey) {
                    $product->linkSales();
                }
            });
        } catch (UniqueConstraintViolationException $exception) {
            if ($path) {
                Storage::disk(Product::PHOTO_DISK)->delete($path);
            }

            return $this->duplicate(Product::findByName($data['name'], $product->id) ?? throw $exception);
        } catch (Throwable $exception) {
            if ($path) {
                Storage::disk(Product::PHOTO_DISK)->delete($path);
            }
            throw $exception;
        }

        if ($path && $previous && $previous !== $path) {
            Storage::disk(Product::PHOTO_DISK)->delete($previous);
        }

        return (new ProductResource($product->withSalesLoaded()))->response();
    }

    /** Off the receipt screen. Receipts that sold it keep it. */
    public function hide(Request $request, Product $product): ProductResource
    {
        if (! $product->isHidden()) {
            $product->hidden_at = now();
            $product->updated_by = $request->user()->id;
            $product->save();
        }

        return new ProductResource($product->withSalesLoaded());
    }

    public function restore(Request $request, Product $product): ProductResource
    {
        if ($product->isHidden()) {
            $product->hidden_at = null;
            $product->updated_by = $request->user()->id;
            $product->save();
        }

        return new ProductResource($product->withSalesLoaded());
    }

    /** Signed-in users only (route group). The URL changes with the photo, so it caches well. */
    public function photo(Product $product): StreamedResponse
    {
        abort_unless($product->photo_path && Storage::disk(Product::PHOTO_DISK)->exists($product->photo_path), 404);

        return Storage::disk(Product::PHOTO_DISK)->response($product->photo_path, null, [
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    private function duplicate(Product $clash): JsonResponse
    {
        return response()->json([
            'message' => 'A product with this name already exists.',
            'code' => 'duplicate-name',
            'product' => new ProductResource($clash->withSalesLoaded()),
        ], 409);
    }
}
