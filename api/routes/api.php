<?php

use App\Http\Controllers\Api\V1\AgreementController;
use App\Http\Controllers\Api\V1\AgreementLifecycleController;
use App\Http\Controllers\Api\V1\AgreementTemplateController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CustomerController;
use App\Http\Controllers\Api\V1\DayController;
use App\Http\Controllers\Api\V1\ExportController;
use App\Http\Controllers\Api\V1\ImportController;
use App\Http\Controllers\Api\V1\MeController;
use App\Http\Controllers\Api\V1\PaymentConfirmationController;
use App\Http\Controllers\Api\V1\PaymentController;
use App\Http\Controllers\Api\V1\ProductController;
use App\Http\Controllers\Api\V1\ProductImportController;
use App\Http\Controllers\Api\V1\PublicAgreementController;
use App\Http\Controllers\Api\V1\ReceiptController;
use App\Http\Controllers\Api\V1\ShopController;
use App\Http\Controllers\Api\V1\TrashController;
use App\Http\Controllers\Api\V1\UserController;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Http\Middleware\EnsureFrontendRequestsAreStateful;

/*
| API for the receipt / agreements SPA (plan §4.5). The SPA is same-origin and authenticates
| with Sanctum's cookie session: GET /sanctum/csrf-cookie, then POST /api/v1/auth/login.
*/

// Receipt, agreement and payment ids are UUIDs; anything else is a 404 rather than a database error.
Route::pattern('receipt', '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}');
Route::pattern('agreement', '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}');
// A customer is addressed by their phone digits.
Route::pattern('customer', '[0-9]{3,30}');
Route::pattern('payment', '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}');
Route::pattern('product', '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}');

Route::prefix('v1')->group(function () {
    Route::post('auth/login', [AuthController::class, 'login'])->middleware('throttle:login');

    Route::get('shop/logo', [ShopController::class, 'logo'])->name('shop.logo');

    // The buyer's read-only page (Phase 6): no login, only with the agreement's secret link.
    Route::get('public/agreements/{token}', [PublicAgreementController::class, 'show'])
        ->where('token', '[A-Za-z0-9_-]{43}')
        ->middleware('throttle:public')
        // No session or cookies for buyers, and a stale login in the same browser can't block it.
        ->withoutMiddleware([EnsureFrontendRequestsAreStateful::class]);

    Route::middleware(['auth:sanctum', 'active'])->group(function () {
        Route::post('auth/logout', [AuthController::class, 'logout']);

        Route::get('me', [MeController::class, 'show']);
        Route::put('me/password', [MeController::class, 'updatePassword']);

        Route::get('shop', [ShopController::class, 'show']);

        Route::middleware('can:shop.update')->group(function () {
            Route::put('shop', [ShopController::class, 'update']);
            Route::post('shop/logo', [ShopController::class, 'uploadLogo']);
            Route::delete('shop/logo', [ShopController::class, 'deleteLogo']);
        });

        Route::get('receipts/next-number', [ReceiptController::class, 'nextNumber']);
        Route::get('receipts/product-names', [ReceiptController::class, 'productNames']);
        Route::get('receipts', [ReceiptController::class, 'index']);
        Route::post('receipts', [ReceiptController::class, 'store']);
        Route::get('receipts/{receipt}', [ReceiptController::class, 'show']);
        // To deliver / ready for pickup, completed, cancelled: owner and staff alike.
        Route::put('receipts/{receipt}/status', [ReceiptController::class, 'updateStatus']);
        Route::post('import/receipts', [ImportController::class, 'receipts']);
        Route::post('import/products', [ImportController::class, 'products']);

        // The product list: owner and staff add and edit; only the owner hides and restores.
        // An edit with a new photo is POSTed as multipart with `_method=PUT`.
        Route::get('products', [ProductController::class, 'index']);
        Route::post('products', [ProductController::class, 'store']);
        Route::get('products/past-sales', [ProductImportController::class, 'pastSales']);
        Route::post('products/import', [ProductImportController::class, 'import']);
        Route::put('products/{product}', [ProductController::class, 'update']);
        Route::get('products/{product}/photo', [ProductController::class, 'photo'])->name('products.photo');
        Route::middleware('can:products.hide')->group(function () {
            Route::post('products/{product}/hide', [ProductController::class, 'hide']);
            Route::post('products/{product}/restore', [ProductController::class, 'restore']);
        });

        Route::get('agreements/summary', [AgreementController::class, 'summary']);
        Route::get('agreements/models', [AgreementController::class, 'models']);
        Route::get('agreements', [AgreementController::class, 'index']);
        Route::post('agreements', [AgreementController::class, 'store']);
        Route::get('agreements/{agreement}', [AgreementController::class, 'show']);
        Route::put('agreements/{agreement}', [AgreementController::class, 'update']);
        Route::post('agreements/{agreement}/approve', [AgreementController::class, 'approve']);
        Route::post('agreements/{agreement}/revert-to-draft', [AgreementController::class, 'revertToDraft']);
        Route::post('agreements/{agreement}/duplicate', [AgreementController::class, 'duplicate']);
        Route::get('agreements/{agreement}/activity', [AgreementController::class, 'activity']);

        Route::get('customers/suggestions', [CustomerController::class, 'suggestions']);
        Route::get('customers', [CustomerController::class, 'index']);
        Route::get('customers/{customer}', [CustomerController::class, 'show']);

        // Clause outcomes (plan §3.1): owner and staff alike, each logged.
        Route::post('agreements/{agreement}/reminders', [AgreementLifecycleController::class, 'sendReminder']);
        Route::post('agreements/{agreement}/buyer-replied', [AgreementLifecycleController::class, 'buyerReplied']);
        Route::post('agreements/{agreement}/terminate', [AgreementLifecycleController::class, 'terminate']);
        Route::post('agreements/{agreement}/refund', [AgreementLifecycleController::class, 'refund']);
        Route::post('agreements/{agreement}/cancel', [AgreementLifecycleController::class, 'cancel']);
        Route::post('agreements/{agreement}/buyer-cancel', [AgreementLifecycleController::class, 'buyerCancel']);
        Route::post('agreements/{agreement}/reopen', [AgreementLifecycleController::class, 'reopen']);
        Route::post('agreements/{agreement}/swap', [AgreementLifecycleController::class, 'swap']);
        Route::post('agreements/{agreement}/upgrade-wording', [AgreementTemplateController::class, 'upgradeDraft']);
        Route::get('agreement-templates', [AgreementTemplateController::class, 'index']);
        Route::post('agreement-templates', [AgreementTemplateController::class, 'store'])->middleware('can:shop.update');
        Route::post('agreements/{agreement}/share', [AgreementLifecycleController::class, 'enableShare']);
        Route::delete('agreements/{agreement}/share', [AgreementLifecycleController::class, 'disableShare']);
        Route::post('agreements/{agreement}/hand-over', [AgreementLifecycleController::class, 'handOver']);
        Route::delete('agreements/{agreement}/hand-over', [AgreementLifecycleController::class, 'undoHandOver']);

        // Payments: owner and staff alike (plan §4.6); every change is in the activity log.
        Route::get('agreements/{agreement}/payments', [PaymentController::class, 'index']);
        Route::post('agreements/{agreement}/payments', [PaymentController::class, 'store']);
        Route::put('payments/{payment}', [PaymentController::class, 'update']);
        Route::delete('payments/{payment}', [PaymentController::class, 'destroy']);
        Route::post('payments/{payment}/restore', [PaymentController::class, 'restore'])->withTrashed();
        Route::post('payments/{payment}/slips', [PaymentController::class, 'addSlips']);
        Route::get('payments/{payment}/slips/{slip}', [PaymentController::class, 'showSlip'])->name('payments.slips.show');
        Route::delete('payments/{payment}/slips/{slip}', [PaymentController::class, 'removeSlip']);
        // One slip per payment, as app versions before several slips use it: the first slip;
        // uploading replaces all of them, deleting removes all of them.
        Route::get('payments/{payment}/slip', [PaymentController::class, 'slip'])->name('payments.slip');
        Route::post('payments/{payment}/slip', [PaymentController::class, 'uploadSlip']);
        Route::delete('payments/{payment}/slip', [PaymentController::class, 'deleteSlip']);

        // The Today screen (Phase 8): one day's payments, receipts, timeline and follow-ups.
        Route::get('day', [DayController::class, 'show']);
        Route::get('day/events', [DayController::class, 'events']);

        // Payment confirmation (Phase 8): the owner ticks off that the money arrived.
        Route::middleware('can:payments.confirm')->group(function () {
            Route::get('payments/to-confirm', [PaymentConfirmationController::class, 'index']);
            Route::get('payments/to-confirm/summary', [PaymentConfirmationController::class, 'summary']);
            Route::post('payments/confirm', [PaymentConfirmationController::class, 'many']);
            Route::post('payments/{payment}/confirm', [PaymentConfirmationController::class, 'store']);
            Route::delete('payments/{payment}/confirm', [PaymentConfirmationController::class, 'destroy']);
        });

        Route::middleware('can:records.delete')->group(function () {
            Route::delete('receipts/{receipt}', [ReceiptController::class, 'destroy']);
            Route::post('receipts/{receipt}/restore', [ReceiptController::class, 'restore'])->withTrashed();
            Route::delete('agreements/{agreement}', [AgreementController::class, 'destroy']);
            Route::post('agreements/{agreement}/restore', [AgreementController::class, 'restore'])->withTrashed();
            Route::get('trash', [TrashController::class, 'index']);
            Route::delete('trash/agreements/{agreement}', [TrashController::class, 'destroyAgreement'])->withTrashed();
            Route::delete('trash/receipts/{receipt}', [TrashController::class, 'destroyReceipt'])->withTrashed();
        });

        Route::middleware('can:data.export')->group(function () {
            Route::get('export', [ExportController::class, 'json']);
            Route::get('export/agreements.csv', [ExportController::class, 'agreementsCsv']);
            Route::get('export/payments.csv', [ExportController::class, 'paymentsCsv']);
            Route::get('export/products.csv', [ExportController::class, 'productsCsv']);
        });

        Route::middleware('can:users.manage')->group(function () {
            Route::get('users', [UserController::class, 'index']);
            Route::post('users', [UserController::class, 'store']);
            Route::patch('users/{user}', [UserController::class, 'update']);
            Route::post('users/{user}/reset-password', [UserController::class, 'resetPassword']);
        });
    });
});
