<?php

namespace App\Enums;

/**
 * Owner-only abilities (plan §4.6). Staff can do everything else.
 * Each case is registered as a Gate, and the list a user holds is sent to the SPA via GET /me
 * so the UI can hide what the user can't do. The server still enforces every one.
 */
enum Permission: string
{
    case UpdateShop = 'shop.update';
    case ManageUsers = 'users.manage';
    case DeleteRecords = 'records.delete';
    case ExportData = 'data.export';
    // Phase 8: tick off that a payment's money arrived (and undo it).
    case ConfirmPayments = 'payments.confirm';
    // Products: hide one from the receipt screen, or restore it. Staff add and edit products.
    case HideProducts = 'products.hide';
    // Buyer cancels: the letter tells the buyer it's final, so only the owner may reopen one (to
    // fix a mistake).
    case ReopenBuyerCancelled = 'agreements.reopen_buyer_cancelled';
}
