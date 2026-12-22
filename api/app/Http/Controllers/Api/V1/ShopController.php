<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Shop\UpdateShopRequest;
use App\Http\Requests\Shop\UploadLogoRequest;
use App\Http\Resources\ShopResource;
use App\Models\ShopSetting;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ShopController extends Controller
{
    private const LOGO_DISK = 'local';

    public function show(): ShopResource
    {
        return new ShopResource(ShopSetting::current());
    }

    public function update(UpdateShopRequest $request): ShopResource
    {
        $shop = ShopSetting::current();
        $shop->fill($request->validated())->save();

        return new ShopResource($shop);
    }

    public function uploadLogo(UploadLogoRequest $request): ShopResource
    {
        $shop = ShopSetting::current();
        $previous = $shop->logo_path;

        $shop->logo_path = $request->file('logo')->store('shop', self::LOGO_DISK);
        $shop->touch();

        if ($previous && $previous !== $shop->logo_path) {
            Storage::disk(self::LOGO_DISK)->delete($previous);
        }

        return new ShopResource($shop);
    }

    public function deleteLogo(): ShopResource
    {
        $shop = ShopSetting::current();

        if ($shop->logo_path) {
            Storage::disk(self::LOGO_DISK)->delete($shop->logo_path);
            $shop->logo_path = null;
            $shop->touch();
        }

        return new ShopResource($shop);
    }

    /**
     * Public: the logo appears on receipts and, later, on the buyer's read-only page.
     */
    public function logo(): StreamedResponse
    {
        $path = ShopSetting::query()->whereKey(1)->value('logo_path');

        abort_unless($path && Storage::disk(self::LOGO_DISK)->exists($path), 404);

        return Storage::disk(self::LOGO_DISK)->response($path, null, [
            'Cache-Control' => 'public, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
