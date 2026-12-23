# Plan: Create button, Order Histories and Self pickup

**Status (2026-12-23):** O0 (mockup, https://claude.ai/artifact/WWT881T3ZDQsE57xTG7s5q) O1 (server), O2 (Create, success screen, Self pickup), O3 (Order Histories, order page) and O4 (links, pop-up removed) and O5 (final checks) are done. All phases are finished. Nothing is committed.

## 1. How it works today
- **Create PDF does two things at once.** With sign-in on (API mode), it saves the receipt to the database, then makes the PDF and downloads it. The save already works without the PDF, so the two can be split safely.
- **Copy image doesn't save.** A receipt sent that way is recorded nowhere.
- **Past receipts are in a small pop-up**, opened by the History button on the receipt screen. It has search, details, duplicate, PDF, copy image and delete.
- **Phone and address are always required**, in the app and on the server. The database itself allows both to be empty.
- **After Create PDF only the products are cleared.** The last customer's name, phone and address stay in the form for the next receipt.

## 2. Your decisions (interview, 2026-12-23)
| Topic | Decision |
|---|---|
| After Create | A success screen with Copy image, Download PDF, View order and New receipt. Nothing downloads by itself. |
| Copy image | Only after Create, so every receipt you send has a saved order and its final number. |
| Self pickup | Address hidden and not required. Phone optional. |
| Pickup on the printed receipt | Shows "Self pickup" and no address. The Delivery fee line stays, at $0.00. |
| History button | Opens the new page. The pop-up is removed once the page does everything it did. |
| Order detail | Its own page. |
| Status | To deliver / Ready for pickup, Completed, Cancelled. |
| Orders saved before this | Completed. |
| New pickup order | Starts Completed. The success screen offers "Not picked up yet". |
| Who changes a status | Owner and staff. Deleting stays owner-only. |
| Extras | Date filter, delivery filter, totals for the list, links from other screens. |

## 3. What you'll see

### 3.1 Receipt screen and dialog
- The dialog's buttons become **Preview** and **Create**. Create saves the order and shows "Saving…" while it works, and a double click can't save twice.
- The **Delivery service** tiles move to the top of the form, with **Self pickup** as a fifth tile. Choosing it hides the address and delivery fee below, so nothing above the click jumps.
- Switching back to a delivery service brings back the address and fee already typed.
- Copy image also leaves the ticket column, for the same reason it leaves the dialog. Preview stays there.

### 3.2 Success screen
- It shows the order number, customer and total, with **Copy image** as the main button, then Download PDF, View order and New receipt.
- A pickup order also has **Not picked up yet**, which changes it to Ready for pickup.
- Offline, it says the order is saved on this device and will sync. Copy image and PDF still work.
- If the image or PDF fails, the order is still saved and the button can be pressed again.
- If saving fails, the dialog stays open with everything still filled in.

### 3.3 Order Histories (`/orders`)
- A menu item after Receipts. Browser-only mode adds it to the Receipt | Products switch.
- **Each row:** number, date and time, customer and phone, items, delivery service, status and total. Copy image and PDF are on the row. A click anywhere else opens the order. On phones a row becomes a card.
- **Status tabs:** All, To deliver, Ready for pickup, Completed, Cancelled.
- **Filters:** date (Today, Yesterday, This week, This month, or a range) and delivery service.
- **Search:** number, customer or phone. `/` jumps to the search box.
- **Totals:** for example "12 orders · $340.00", for everything that matches and not just the page shown.
- Numbered pages. Back from an order returns to the same search, filters and page.
- Orders waiting to sync stay at the top with **Sync now**.
- Added in the mockup (keep or drop): an open order's row has a **Mark completed** tick, so finishing one doesn't need its page.

### 3.4 Order detail (`/orders/:id`)
- The receipt as it prints on one side. On the other: status, customer, delivery, items, warranties, notes, who created it and when.
- **Actions:** Copy image, Download PDF, change status, Duplicate, and Delete (owner, with Undo).
- It shows who last changed the status and when.
- Receipts on Today, a customer's page and an agreement link here.

## 4. Status rules
- The database keeps three values: `open`, `completed` and `cancelled`. An open order reads "To deliver" or "Ready for pickup" depending on its delivery service.
- Any status can be changed to any other, so mistakes are easy to fix. Cancelling asks first.
- **A cancelled order is left out of** the order totals, Today's receipts count and total, product sales and best sellers, and the customer's receipt count, total and warranties. It stays visible in lists with a Cancelled badge.
- **A receipt made at an agreement's hand-over starts Completed**, because the goods were already handed over.
- If that receipt is cancelled, the agreement says so and offers Create receipt again. The new one takes its place.
- Changing a status needs a connection. An order that hasn't synced yet can't change status until it does.

## 5. Defaults I chose (say if any should change)
- **The form clears fully after Create**, customer included, so one buyer's address can't end up on the next buyer's receipt. The delivery service stays selected unless it was Self pickup, which goes back to the default.
- A pickup receipt without a phone number leaves out the phone line.
- Saved orders can't be edited, as now. To fix one, duplicate it and cancel the first.
- Past receipts print with today's shop name, address and logo, as now.
- Browser-only mode gets the same pages and statuses, but still keeps only the last 50 receipts in the browser. The page says so.
- "This week" starts on Monday. Dates use the date printed on the receipt.
- Khmer menu label: **ប្រវត្តិការបញ្ជាទិញ**. Please check the wording.

## 6. Technical outline

### Server
- One additive migration on `receipts`: `status` (default `completed`, which fills in old rows), `status_changed_at`, `status_changed_by`, plus a check constraint and an index.
- `POST receipts`: address is required unless `delivery_service` is `pickup`; phone likewise. For a pickup the server saves no address and a $0 fee. It works out the first status itself, so receipts queued by the old version still sync.
- `PUT receipts/{id}/status`: owner and staff.
- `GET receipts`: new optional `page`, `status`, `service`, `from` and `to`, with totals in `meta`. Without `page` it answers exactly as today, so an old tab keeps working.
- Cancelled orders are left out in `DayController`, `CustomerController`, `Product` sales and `ProductImportController`.
- The JSON export and the browser-to-account import carry the status. An imported receipt without one is Completed.

### App
- New `src/features/orders/`: list page, detail page, status badge and menu, success screen.
- One shared piece draws a saved receipt off-screen for its PDF or image. It replaces the copies in `ReceiptPage.vue` and `DayReceiptList.vue`.
- `useServerReceiptFlow` splits into save and export. `CustomerInfoDialog.vue` emits `create` instead of `create-pdf`.
- `receiptStore`: pickup counts the fee as 0 and skips the address and phone checks.
- `ReceiptPreview.vue` and `ReceiptPreviewElderly.vue`: the Self pickup lines. Delivery receipts don't change.
- `ReceiptHistoryPanel.vue` is removed last, after its features are on the page.
- Texts that say "Create PDF" or "Open History" are updated, in English and Khmer.

## 7. Risks and how each is handled
| Risk | Handling |
|---|---|
| Printed receipts change by accident | Pixel comparison of old and new builds for delivery receipts, both templates |
| Totals change for existing data | Old orders become Completed, so every current total stays the same. Checked on a copy of the real data |
| An old tab or offline queue sends the old format | The server accepts it; covered by tests |
| A feature of the pop-up gets lost | Its existing tests move to the page before it is removed |
| The menu gets crowded on phones | The bar already scrolls sideways; checked at phone width in Khmer |

## 8. Phases (each waits for your "next")
- **O0 Mockup:** a clickable canvas of the dialog, success screen, list and detail, on desktop and phone, for your sign-off.
- **O1 Server:** migration, pickup rules, status, filters, totals, and Pest tests.
- **O2 Create and Self pickup:** the dialog, success screen, printed pickup receipts, both modes.
- **O3 Order Histories:** the list and detail pages, filters, totals, status changes, sync.
- **O4 Joining up:** links from Today, customers and agreements, the cancelled rules on those screens, History button, export and import, then remove the pop-up.
- **O5 Checks:** all tests, both builds, browser runs (desktop and phone, light and dark, English and Khmer, owner and staff, offline), pixel comparison, and a run on a copy of the real data.

## 9. Before O1
- The cancellation-letter work is finished but not committed. Commit it first, so the two features don't mix in one change.
- As of the last notes, the dev database still needs that feature's migration. Back it up, then run both migrations together after O1.

## 10. Progress
- **O1 done (2026-12-23):** order status, Self pickup rules, the filters, totals and tab counts for Order Histories, and cancelled orders left out of every total. One additive migration, already run on the dev database after a backup (`DB_BACKUP/dump-receipt_pdf-202612231036-before-order-status.sql`). All 10 existing receipts are Completed.
- **O1 checks:** Pest 590/590 (39 new) and Pint pass. On a copy of the real data, every row and figure was the same before and after the migration, and it rolls back cleanly. The backup was restored to prove it works.
- **O1 details:** `delivery_service` is `pickup`. `GET receipts?page=` also returns each tab's count. Searching digits finds a phone however it is spaced. The agreement's receipt carries its status. A status sent while creating is ignored: the server decides it.
- **Before O3:** only the Order saved screen showed a status. Delivery receipts made in the meantime are saved as To deliver.
- **O2 done (2026-12-23):** Create saves the order and downloads nothing; the Order saved screen has Copy image, Download PDF, New receipt, and "Not picked up yet" for a pickup. Self pickup hides the address and fee. The form clears after saving. View order is built but stays hidden until O3 adds the `order` route. Copy image is gone from the ticket and the dialog.
- **O2 checks:** Vitest 720/720. In headless Edge against a separate test server: delivery, pickup, refusal, double press, offline and sync, dark mode, Khmer on a phone. Receipts old vs new: same size and layout; ±1/255 rounding plus one edge pixel in two Khmer A6 cases.
- **Seen, not changed:** image and PDF text has uneven word spacing ("FinalTotal", "CustomeName") in headless Edge, in the old version too.
- **O3 done (2026-12-23):** the Order Histories menu, list (tabs, search, date and delivery filters, totals, pages, Mark completed with Undo, Copy image, PDF, waiting orders with Sync now) and the order page (receipt, details, status, Duplicate, Delete with Undo), in both modes. View order now shows. Browser-only mode also leaves cancelled orders out of product sales. Duplicate asks before replacing a started receipt; deleting an unsent order asks first.
- **O3 checks:** Vitest 743/743. Headless Edge with 34 test orders: desktop at 1440 and 1024, dark mode, Khmer on a phone, owner and staff, browser-only mode at 360 px; the O2 flow again; printed receipts as in O2. No server code changed.
- **O4 done (2026-12-23):** the ticket's button is now Order Histories and opens the page; the Receipt History pop-up, its text and the code only it used are removed. Today's receipts and activity, the customer's receipts and warranties, and the agreement link to the order, with a status badge. Today's receipt count leaves out cancelled orders. A cancelled hand-over receipt is named on the agreement, with Create receipt again. Order rows also show who made the order and its warranty, as the pop-up did. Export and import already carried the status (O1).
- **O4 checks:** Vitest 740/740. Headless Edge: every link, cancelling a hand-over order and seeing it on Today, the customer and the agreement, Khmer on a phone, browser-only mode, and the O2 and O3 flows again. No server code changed.
- **Also fixed:** leaving Today cancels a refresh still waiting. It had made one Today test fail now and then.
- **O5 done (2026-12-23), no app code changed:** Pest 590/590, Pint, Vitest 740/740, both builds. 96 screen checks (8 screens, English and Khmer, light and dark, desktop, tablet and phone). Create, pickup, refusal, offline and sync, the list, the links and staff rights again. Printed receipts against the old version: as in O2.
- **O5 on a copy of the real data:** all 10 orders, 6 days on Today and 9 customers show the figures in the database; cancelling and completing an order moves the total. The live data was only read, and is unchanged.
