# Plan: Warranty option on receipts

Status: **All phases done (W1–W5)**, 2026-12-13. See §7 for what was built, the deviations from this plan, and the final checks. Nothing is committed yet.

## 1. Goal

While building a receipt, the user can tick **Warranty** on any product and enter how long it lasts.
The receipt (PDF and image, Standard and Elderly templates) prints the warranty under that product
with its end date. Everything works the same in browser-only mode and in API mode, offline included.

## 2. Decisions

### 2.1 From the interview (2026-12-13)

| # | Question | Decision |
|---|----------|----------|
| 1 | Scope | **Per product.** Each product row has its own warranty. |
| 2 | Input | **Number + unit (days / months / years) + one-tap presets**: 7 days, 1 month, 3 months, 6 months, 1 year. |
| 3 | Printed text | **Length + end date**: "Warranty 6 months · until Jun 13, 2027". |
| 4 | Placement on the receipt | **A small line under the product name.** No new column, so A5/A6 isn't squeezed. |
| 5 | Row control | **A "Warranty" tick box under each product row.** Ticking it opens the controls inline, with the end date shown live. |
| 6 | Starting value | **The last length used on this device.** The very first time it's 6 months. |
| 7 | Shop conditions | **Yes.** A "Warranty conditions" text in Business Information, printed only on receipts that have a warranty. |
| 8 | Extras | **All four**: auto-fill by product name, warranty status in history, "Apply to all", and warranty on the customer page. |

### 2.2 Defaults I chose (tell me if any should change)

| # | Topic | Default |
|---|-------|---------|
| D1 | When the warranty starts | The **receipt date** (`issued_on`). |
| D2 | End-date rule | Start + N days, or calendar months/years. A short month ends on its last day: 31 Jan + 1 month = 28 Feb, and 29 Feb + 1 year = 28 Feb. This is the same rule as the payment schedule. The end date is the **last covered day** (inclusive). |
| D3 | Limits | Whole numbers only: days 1–365, months 1–60, years 1–10. Anything longer, such as "lifetime", goes in Notes. |
| D4 | Quantity > 1 | One warranty line covers every unit of that product. |
| D5 | End-date format | Follows each template's own date style: Standard "Jun 13, 2027", Elderly "13-06-2027". |
| D6 | Conditions on old receipts | **Saved with the receipt** at the time it's made. Re-downloading an old receipt prints the conditions it was sold with, not today's. Unlike the logo, conditions are terms the customer agreed to. |
| D7 | Who edits the conditions | Same as the other shop info. Browser-only: anyone on this device. API mode: owner only. |
| D8 | Ticked but empty | Blocks Continue / PDF / Copy image like any other product error, with an inline message. |
| D9 | Duplicate | Keeps each product's warranty. The end date is recalculated from the new receipt's date. |
| D10 | Agreement hand-over receipt | Starts without a warranty. Auto-fill by product name (decision 8) fills it if that model was sold before with one. |
| D11 | Khmer wording | "ធានា ៦ ខែ · រហូតដល់ …", units ថ្ងៃ / ខែ / ឆ្នាំ, label "ការធានា". You can correct the wording during review. |

### 2.3 Gaps this plan fixes (things not asked for)

- **The receipt date can be stale.** Today `receiptDate` is set when the page loads. A tab left open overnight prints yesterday's date, while the server saves `issued_on = today()`. With a warranty, that would print the wrong end date. Fix: refresh the date (and a new ISO `issuedOn`) right before Preview, PDF and Copy image. This only changes a receipt made after midnight in a tab opened the day before. It then prints the correct date.
- **Re-download and Duplicate would lose the warranty** unless it's saved: on the server (`receipt_items`) and in local history entries.
- **Offline receipts.** The outbox stores the API body, so the warranty and the conditions snapshot travel with it. No extra work, but it's covered by a test.
- **Browser-only → API import.** `ImportLegacyReceipts` carries the warranty fields, so receipts made in browser-only mode with a warranty keep it.
- **Data export.** The JSON export includes the item warranty, the receipt's conditions snapshot and the shop's conditions.
- **The PDF uses a separate copy of the styles.** Scoped styles are stripped from the capture, so every new receipt class must also go into `getPdfCaptureCss` and `getPdfCaptureCssElderly`. Otherwise the preview looks right but the PDF doesn't.
- **Product objects made inline.** `ReceiptPage.vue` (twice) and `receiptPrefill.js` build product objects by hand. They'll use one exported `createProduct()`, so every product has `warranty: null`.

## 3. UX / UI specification

Colours, radius and chip styling come from what's already there: `ChipGroup.vue`, `Input.vue`, the `#854836` / `#FFB22C` / `#eadfce` palette and the dark-mode pairs. No new design language.

### 3.1 Product row (editor)

Desktop (md+): the warranty line sits under the row's grid, lined up with the Name column (past the drag handle). It spans the full width.

```
⠿ [iPhone 13 128GB          ] [ 1 ] [ 450.00 ] [ $450.00 ]  🗑
   ☑ Warranty   [ 6 ] [ months ▾ ]   → until Jun 13, 2027
                ( 7 days )( 1 month )( 3 months )(■6 months)( 1 year )   ⧉ Apply to all products
                Filled from the last sale of this product
⠿ [Phone case               ] [ 1 ] [   5.00 ] [   $5.00 ]  🗑
   ☐ Warranty
```

Mobile (card layout): the same block sits at the bottom of the card, and the chips wrap.

Behaviour:
- **Unticked**: a single quiet line, "☐ Warranty" (muted text, 14px). It doesn't distract on rows that never use it.
- **Tick**: sets the warranty to the last length used (decision 6) and focuses the number box. The chip matching the current value is highlighted.
- **Chip**: sets the number and unit in one tap, and remembers them as "last used".
- **Number box**: digits only, like the existing quantity input. **Unit select**: Days / Months / Years. A value out of range is clamped when the box loses focus (D3).
- **"→ until …"** updates live, from the receipt date. It's linked to the number box with `aria-describedby`.
- **Untick**: clears the warranty (`warranty: null`).
- **Apply to all products**: shown only when there are 2 or more products and this row's warranty is valid. It sets the same warranty on every product. A toast confirms it ("Warranty set on 4 products") with **Undo**, using the toast's existing `action`.
- **Auto-fill** (decision 8): when the name **exactly** matches a product sold before (trimmed, case-insensitive), and the user hasn't touched this row's warranty, the row takes that product's last warranty. A muted hint shows "Filled from the last sale of this product". If the name then stops matching and the warranty is still the auto-filled one, it's cleared again. If the last sale had no warranty, nothing changes. Auto-fill never overrides a manual choice.
- **Validation** (D8): the message shows under the warranty line, e.g. "Enter 1–60 months". The row gets the same red state as other fields.
- **Keyboard**: Tab order is tick box → number → unit → chips → Apply to all. Enter in the number box does what Enter does in the other row inputs (adds or focuses the next row). The tick box is a real `<input type="checkbox">` with a `<label>`. The chips are a `ChipGroup` (radio group).

### 3.2 Right-hand summary panel

In "Preview data", add a row **"Warranty: 2 of 3 products"**, shown only when at least one product has a warranty.

### 3.3 Receipt (PDF / image / preview)

Standard: a second line inside the product-name cell, smaller (12px), in brand brown `#854836`, with a small inline shield SVG:

```
PRODUCT NAME                          QTY    UNIT PRICE      TOTAL
──────────────────────────────────────────────────────────────────
iPhone 13 128GB                         1       $450.00    $450.00
🛡 Warranty 6 months · until Jun 13, 2027
Phone case                              1         $5.00      $5.00
```

Elderly: the same line at 15px (that template's larger type), with the date as "13-06-2027".

Footer, both templates: when at least one product has a warranty **and** the conditions text isn't empty, a box titled "Warranty conditions" prints above the Notes box. It uses the dashed style the Notes box already has, so it looks native. Line breaks are kept (`white-space: pre-line`).

A receipt with **no** warranty renders **pixel-identical** to today's (verified in W5).

### 3.4 Business Information dialog

Add a textarea **"Warranty conditions"** under the existing fields. It holds up to 1000 characters and shows a counter. Helper text: "Printed on receipts that include a warranty. Leave empty to print none." Placeholder: "e.g. Covers factory defects only. Not water, drop or screen damage." In API mode it's read-only for staff, like the other fields.

### 3.5 Receipt history panel

- On each entry with a warranty, a badge next to the number:
  - **Green "Under warranty · until Jun 13, 2027"** when any product's end date is today or later. The date shown is the latest end.
  - **Muted "Warranty ended"** when every warranty has passed.
- Expanded details list each product's warranty line plus its own status.
- Search by phone (already there) is how staff find the customer's receipt when they come back.

### 3.6 Customer page (API mode)

A **"Warranty"** card between Agreements and Receipts, shown only if the customer has any warranty item:

```
WARRANTY
iPhone 13 128GB   · R-20261213-004   [Until 13 Jun 2027 · 182 days left]
AirPods Pro       · R-20260105-011   [Until 5 Feb 2027 · 54 days left]
▸ Show ended (2)
```

Active warranties come first, soonest ending first. Ended ones are folded behind "Show ended (n)". Dates go through `lib/time.js` `formatDayLabel`, which is Khmer-safe (see the Windows `km-KH` gotcha).

## 4. Data model

### 4.1 App (draft, history entries, local storage)

```js
product = { id, name, quantity, unitPrice, warranty: null | { value: 6, unit: 'day' | 'month' | 'year' } }
receipt store: + issuedOn (ISO 'YYYY-MM-DD', refreshed with receiptDate)
history entry: + issuedOn, + warrantyTerms ('' when none)
```

- Old drafts and old history entries have no `warranty` or `issuedOn`. They read as "no warranty". Nothing breaks.
- "Last used" lives in `localStorage['receipt-pdf-creation-warranty-last']`.
- Auto-fill state is held in `ProductRow` (local), never in the product. It isn't persisted or sent.

### 4.2 Shared rules: `src/lib/warranty.js` ⇄ `api/app/Support/Warranty.php` (keep in step)

- `WARRANTY_UNITS = { day: 365, month: 60, year: 10 }`, plus `WARRANTY_PRESETS`.
- `warrantyEndDate(issuedOnIso, value, unit)` → ISO (D2).
- `isValidWarranty(warranty)` and `clampWarrantyValue`.
- `warrantyLabel(t, warranty)` → "6 months"
- `warrantyStatus(endIso, today)` → `{ active, daysLeft }`
- `receiptWarrantySummary(entry)` → `{ count, latestEnd, active }` for the history badge.

### 4.3 API (one additive migration)

| Table | New columns |
|-------|-------------|
| `receipt_items` | `warranty_value` smallint null, `warranty_unit` varchar(10) null, `warranty_ends_on` date null (computed by the server on save) |
| `receipts` | `warranty_terms` text null (the conditions as printed: D6) |
| `shop_settings` | `warranty_terms` text null |

Postgres CHECK constraints:
- the item's three warranty columns are all null or all set
- `warranty_unit IN ('day', 'month', 'year')`
- `warranty_value >= 1`

API changes:
- `StoreReceiptRequest`: `items.*.warranty_value` and `items.*.warranty_unit` are both or neither, and the range depends on the unit (`Warranty::itemRules()`, modelled on `PaymentSchedule::rules`). `warranty_terms` is nullable, max 1000.
- `CreateReceipt`:
  - computes `warranty_ends_on` from `issued_on`
  - stores `warranty_terms` only if at least one item has a warranty
- `ReceiptResource`: adds the three item fields and `warranty_terms`.
- `receipts/product-names`: adds a sibling key `warranties: { "<name>": {value, unit} | null }` holding the latest sale of each listed name. `data` stays the plain list, so older clients are unaffected.
- `CustomerController@show`: adds `warranties: [{receipt_id, receipt_number, issued_on, name, quantity, warranty_value, warranty_unit, warranty_ends_on}]`. It covers the customer's receipts that aren't in Trash, up to 100.
- `ShopResource` / `UpdateShopRequest`: `warranty_terms` (owner only, like the existing `PUT shop`).
- `ExportController`: the new fields. `ImportLegacyReceipts`: reads `products[].warranty`, `issuedOn` and `warrantyTerms`, and drops an invalid warranty rather than failing the entry.

## 5. Phases

Each phase leaves the app working and fully tested. I'll stop after each one for your "next".

### W1: Core in the app (browser-only mode complete)
- `src/lib/warranty.js` (new) + tests.
- `receiptStore.js`:
  - export `createProduct()` with `warranty: null`
  - add `issuedOn` and `refreshReceiptDate()`
  - warranty validation in `validateProducts`
  - `duplicateFrom` keeps warranties
  - the `warrantyCount` getter
- `ReceiptPage.vue`:
  - use `createProduct()`
  - refresh the date before Preview, PDF and Copy
  - pass `issuedOn` and the conditions to the templates
  - add the summary row
- `receiptPrefill.js`: use `createProduct()`.
- `ProductRow.vue`: the warranty block (tick box, number + unit, ChipGroup presets, live end date, error). It could be a new `WarrantyField.vue` so the row stays readable.
- `ReceiptPreview.vue`, `ReceiptPreviewElderly.vue`, `ReceiptFooter.vue`: the warranty line, the conditions box, and the new optional props `issuedOn` and `warrantyTerms`.
- `usePdfGenerator.js`: capture CSS for the new classes in both templates.
- `useReceiptHistory.js` (local): entries store `issuedOn` and `warrantyTerms`.
- `en.json` + `km.json`: every new string, in both files (`locales.test.js`).

### W2: Saved on the server
- Migration, `App\Support\Warranty`, `StoreReceiptRequest`, `CreateReceipt`, `ReceiptResource`, `ExportController`, `ImportLegacyReceipts`, plus Pest tests:
  - validation matrix
  - end-date edge cases (31 Jan, 29 Feb)
  - idempotent retry
  - offline `client_number` with `issued_on`
  - export
  - import
- `receiptMapping.js`: `toApiReceipt` / `fromApiReceipt` / `draftToEntry` carry `warranty`, `issuedOn` and `warrantyTerms`.
- Migrate the dev DB `receipt_pdf` with a plain `php artisan migrate` (additive; never `fresh`), after a JSON backup. Your API on 8006 runs from disk, so it needs the new columns before the new app talks to it.

### W3: Warranty conditions
- `shop_settings.warranty_terms`, `ShopResource`, `UpdateShopRequest`, `businessInfoApi` / `businessInfoLocal` / `businessInfoStore`, and `BusinessInfoDialog.vue` (the textarea).
- The snapshot (D6): the draft prints the shop's current text, and saved receipts and history entries print their own `warrantyTerms`.

### W4: Extras
- **Auto-fill by product name**:
  - browser-only: the latest local history entry per name
  - API: the `warranties` map from `product-names`, plus the outbox
- **Apply to all**, with Undo.
- **History badges + details** (`ReceiptHistoryPanel.vue`).
- **Customer page card** (`CustomerDetailPage.vue` + `CustomerController@show`).

### W5: Verification
- All Vitest and Pest suites pass. The baselines are 396 Vitest and 367 Pest tests. New tests are added in every phase.
- **No visible change without a warranty**: compare old and new builds in headless Edge (pixelmatch on screenshots, PNG from the clipboard, and PDFs with CreationDate/ID stripped), Standard and Elderly, A4/A5/A6, en and km. The editor screen *does* change (the new tick box line). That's intended.
- **API end-to-end** on the isolated pair (`receipt_pdf_test`, API 8012 / app 5175):
  - create a receipt with warranties
  - PDF and image show the line and the conditions
  - history badge
  - re-download prints the old conditions after they're changed
  - Duplicate
  - offline create → sync
  - customer page
  - staff can't edit the conditions
- Long product names and long conditions text wrap correctly on A6. Dark mode for every new control.

## 6. Not included

- Warranty claims or repair tracking.
- A per-product warranty catalogue (auto-fill from past sales covers most of it).
- "Lifetime" or free-text warranties.
- Warranty on agreements themselves.
- A "under warranty" filter in history or on the customers list.

Ask if you want any of these.

## 7. Progress log

### W1: core in the app (done 2026-12-13)

New files:
- `src/lib/warranty.js`: units, presets, validity, end date, printed text, status, and the last length used.
- `src/components/receipt/WarrantyField.vue`: the tick box, number, unit, chips, live end date, error and Apply to all.
- `src/components/receipt/warrantyIcon.js`: the printed shield, as an SVG data URL.

Changed:
- `receiptStore.js`:
  - `createProduct()` is exported, with `warranty: null`
  - the date is held as `issuedOn` and refreshed by `refreshReceiptDate()`
  - added `warrantyCount`, `applyWarrantyToAll` / `restoreWarranties`, and the warranty check in `validateProducts`
  - `duplicateFrom` keeps valid warranties
- `ReceiptPage.vue`:
  - refreshes the date before Preview, Copy image and Create PDF
  - Apply to all, with an Undo toast
  - a "Warranty: n of m products" summary row
  - passes `issuedOn` to every render
  - local history entries keep `issuedOn`
  - browser-only toasts now honour a longer duration (still 3 s by default)
  - the Undo button closes the toast
- `ProductRow.vue` / `ProductTable.vue`:
  - the warranty block sits under each row
  - on phones, Delete now comes after it
- `ReceiptPreview.vue`, `ReceiptPreviewElderly.vue`, `ReceiptFooter.vue`:
  - the warranty line, with the icon on its first line
  - the conditions box, using the `warrantyTerms` prop (W3 supplies the text)
  - on Standard, a row with a warranty aligns to the top
- `usePdfGenerator.js`: capture CSS for every new class.
- `ChipGroup.vue`: an optional `size="sm"`. The default is unchanged.
- `receiptPrefill.js`: uses `createProduct()`.
- `en.json` / `km.json`: the `warranty.*` section, plus `summary.warranty*` and `validation.warranty.*`.

Deviations:
- D11: the Khmer text uses Western digits ("ធានា 6 ខែ"). The receipt prints Western digits everywhere, so this matches.
- **The printed icon is an `<img>`, not inline SVG.**
  - html2canvas draws receipt text lower than the browser lays it out. The capture CSS moves the icon down to match: `margin-top` 3.5px on Standard and 8px on Elderly, measured in Edge.
  - An inline SVG moved that way gets its bottom clipped in the PDF. An image moves cleanly.
  - On screen the icon is centred on the first line (1.9px / 2.5px). Long lines wrap in narrow cells.

Verification:
- **Vitest:** 445 tests. 49 are new, in these files:
  - `lib/warranty.test.js`
  - `stores/receiptWarranty.test.js`
  - `features/warrantyUi.test.js`
  - the capture CSS test in `usePdfGenerator.test.js`
- **Known flaky test:** `today.test.js` › "steps back and forward" fails about 1 run in 3 under load. It's the Phase 8 Today page, with no files in common with this work, and it passes when run alone.
- **Browser (headless Edge, browser-only build):**
  - tick, chips, clamping, the live end date and the summary row
  - the Standard and Elderly captures show the line under the right products
  - the icon is level with the text in both captures (measured to within 0.5 CSS px of the on-screen layout)
  - desktop light and dark, and phone
- **No-warranty receipts unchanged:** compared against a copy with my edits to the four rendering files reverted (ReceiptPreview, ReceiptPreviewElderly, ReceiptFooter, usePdfGenerator).
  - **0 different pixels in all 14 captures**: Standard and Elderly × A4/A5/A6 × en/km, with drafts saved before warranties existed (no `warranty` key) and with `warranty: null`.
  - **The PDFs are identical** apart from CreationDate/ID (3 checked).

At the end of W1, in API mode, the app printed the warranty on the PDF made at the time, but the server didn't store it yet. Re-downloading it from history, or syncing it after working offline, dropped the warranty. W2 fixes this.

### W2: saved on the server (done 2026-12-13)

API (`api/`):
- **Migration** `2026_12_13_090000_add_warranties.php`. It's additive and every new column is null on existing rows:
  - `receipt_items.warranty_value`, `warranty_unit`, `warranty_ends_on`
  - `receipts.warranty_terms`
  - `shop_settings.warranty_terms` (W3 will use it)
  - A Postgres CHECK: the three item columns are all null or all set, with the count in its unit's range.
- **`App\Support\Warranty`**: `UNITS`, `isValid`, `endsOn`, `columns`, `itemRules`, `TERMS_MAX`.
  - `itemRules` uses `Rule::forEach`, so each item is checked against its own unit. It has to be the attribute's only rule: Laravel doesn't compile a `forEach` placed inside a rule list for a wildcard attribute.
- **`StoreReceiptRequest`**: the item's count and unit are both sent or neither. `warranty_terms` is nullable, up to 1000 characters.
- **`CreateReceipt`**:
  - works out `warranty_ends_on` from the receipt date (the shop's day, or the printed date for receipts made offline)
  - keeps the conditions only when a product has a warranty
- **`ReceiptResource`**: three item fields and `warranty_terms`. They're always present (null / `''`), so the Today page gets them too.
- **`ExportController`**: the item fields, `receipts.warranty_terms` and `shop.warranty_terms`.
- **`ImportLegacyReceipts`**:
  - reads `issuedOn`, then the printed date
  - reads `products[].warranty` and `warrantyTerms`
  - an invalid warranty is dropped, not the entry
- **Shared fixture** `api/tests/fixtures/warranty-end-dates.json`, 18 cases. Pest and Vitest both run it, so `Warranty.php` and `warranty.js` can't drift apart.

App:
- **`receiptMapping.js`**:
  - a warranty is sent only for products that have one, so receipts without one send exactly the same body as before
  - `warranty_terms` is sent only when a product has a warranty
  - entries read back `issuedOn`, `products[].warranty` and `warrantyTerms`
  - `draftToEntry` copies them
- **`useRemoteReceiptHistory.js`**: an offline receipt sends the date printed on it.
- **`useServerReceiptFlow.js`** (gap fix):
  - the draft sends `issuedOn`
  - if the server dates the receipt differently (the device's date is off), the PDF prints the server's date, so the printed end dates match what's saved
- **`DayReceiptList.vue`** (gap fix): Today's PDF and Copy image pass the receipt date, so they print the end date as well.

Changed existing tests: two exact-shape checks now include the new fields.
- `ReceiptTest` item JSON: + three null warranty keys
- `receiptMapping.test.js` products: + `warranty: null`

Verification:
- **Pest:** 443 pass, 367 before + 76 new (`Unit/WarrantyTest.php`, `Feature/Api/ReceiptWarrantyTest.php`). Pint is clean.
- **Vitest:** 470 pass, 445 + 25 new. The production build passes.
- **Migration:** rolled down and up on `receipt_pdf_test`.
- **Dev DB `receipt_pdf`:** migrated with a plain `migrate`, after a backup to `api/storage/app/backups/receipt_pdf-before-warranty-2026-12-13.json`. Its 34 agreements and 70 payments are intact.
- **API mode end-to-end** on the isolated pair (8012/5175), 12 checks pass:
  - create → the server stores 2027-06-13 and 2027-12-13
  - the history image is rebuilt from the server with the warranty lines
  - Duplicate keeps the warranties
  - offline → PDF, queued with its date and warranties → synced with the same end dates
  - the Today page image
  - no page errors

### W3: warranty conditions (done 2026-12-13)

API:
- **Shop info:** `ShopSetting` (fillable), `UpdateShopRequest` (`warranty_terms`, nullable, up to 1000 characters) and `ShopResource` (`warranty_terms`, `''` when empty). Owner only, like the rest of `PUT shop`. The column came with the W2 migration.

App:
- **Shared helpers** in `lib/warranty.js`: `WARRANTY_TERMS_MAX` (1000) and `printedWarrantyTerms(products, terms)`, the shop text trimmed, only when a product has a warranty. `receiptMapping.js` uses it too.
- **Store:** `businessInfoApi` maps `warranty_terms`. `businessInfoStore` holds `warrantyTerms`:
  - saved with the other shop info
  - rolled back if the server refuses
  - cleared by Reset to defaults
  - shop info saved before warranties reads as `''`
- **`BusinessInfoDialog.vue`:**
  - a "Warranty conditions" box (4 rows) with a character count, a hint and a placeholder; read-only for staff
  - a `focus="warrantyTerms"` prop opens it with the cursor in the box
- **`ShopSettingsPage.vue`** (gap: the owner edits shop info here in API mode): a "Warranty conditions" card with the same box, count and server field errors; read-only for staff.
- **`ReceiptPage.vue`:**
  - the draft (hidden capture element and Preview) prints the shop's current text
  - re-downloads print the entry's own `warrantyTerms` (D6)
  - local history entries keep the snapshot
  - the server flow sends it (`shop` option on `useServerReceiptFlow`)
  - summary row "Warranty conditions: Printed", or an **Add** link that opens Business info with the cursor in the box (only when a product has a warranty; staff see "None")
- **`DayReceiptList.vue`**: re-downloads print the receipt's own conditions.
- **`useLegacyImport.js`**: conditions set in this browser are imported with the shop info. They never overwrite conditions already on the server.
- **Strings:** `businessInfo.warrantyTerms*`, `businessInfo.characterCount` and `summary.warrantyTerms*`, in en and km.

Fixed while checking (W1 layout):
- **The warranty line has its own row** across the table (`pdf-warranty-row`, `pde-warranty-row`), under its product (`pdf-row-with-warranty` / `pde-row-with-warranty`, sharing one bottom border).
  - At A6 the name column is narrow (true before this work, for long names too), and the line broke mid-word ("Warr / anty / 6 / month / s"). It now stays on one line.
  - At A4 it looks the same as before.
  - The Elderly A6 sample receipt is 830px shorter.
- **The "Add" link's weight** sits on its wrapper: `style.css` resets a button's font.

Found, not changed (it predates this work): on Elderly A6 the product table is wider than its card, so the Total column sticks out past the card's right border, with or without warranties.

Changed existing tests (exact shapes, plus the new field):
- `BusinessInfoDialog.test.js`
- `businessInfoApiMode.test.js` (×2)
- `persistence.test.js`
- `ShopTest.php`
- the W1 template tests, for the new row

Verification:
- **Vitest:** 488, 470 + 18 new (`warrantyTerms.test.js`, `warrantyTermsApi.test.js`, plus import and flow cases). The new-row checks were added inside the W1 template tests.
- **Pest:** 447, 443 + 4 shop-conditions tests.
- **No-warranty receipts:** still 0 different pixels in all 14 captures, PDFs identical. The two newer-draft cases also had conditions saved in Business info, and nothing printed.
- **Browser-only visual check:**
  - summary rows
  - Add focuses the box
  - the dialog in light, dark and on a phone
  - captures on Standard/Elderly × A4/A6, with long English + Khmer conditions
- **API mode end-to-end** on the isolated pair (8012/5175), 12 checks pass:
  - the owner sets conditions on Shop settings → a receipt keeps them
  - the owner changes them in Business info → re-downloading the first receipt prints the old text, and a new receipt keeps the new text
  - staff see both screens read-only, and the server refuses their change
  - no page errors
- **Dev DB:** W3 has no new migration (the column came with W2), so nothing to run.

### W4: extras (done 2026-12-13)

"Apply to all" with Undo was already built in W1. W4 adds the other three extras.

API:
- **`GET receipts/product-names`** gains a sibling key `warranties`: the warranty on the latest sale of each listed name, `{ "iPhone 13": { value: 6, unit: "month" } }`.
  - It uses Postgres `DISTINCT ON`, skips receipts in Trash, and follows the `q` filter.
  - `data` is still the plain list.
  - Deviation: a name whose latest sale had no warranty is left out rather than sent as `null`, so the reply stays small. An empty map is sent as `{}`.
- **`GET customers/{phone}`** gains `warranties`: the customer's products with a warranty, latest end first, at most 100, without Trash. Each has `receipt_id`, `receipt_number`, `issued_on`, `name`, `quantity`, `warranty_value`, `warranty_unit` and `warranty_ends_on`.

App:
- **`lib/warranty.js`:** `productNameKey`, `latestWarrantiesByName`, `entryIssuedOn`, `entryWarranties`, `receiptWarrantySummary` and `warrantyTimeLeft`.
- **Where past sales come from** (`lastWarranties`, a Map from name key to warranty or null):
  - browser-only: this browser's history (`useReceiptHistory`)
  - API: receipts waiting to sync and receipts saved from this tab first, then the server map (`useRemoteReceiptHistory`, through the new `receiptsApi.productNameDetails`)
- **`features/receipts/useWarrantyAutoFill.js`:**
  - **Matching:** a product whose name matches a past sale (trimmed, case ignored) takes that sale's warranty. Renaming it while the warranty is still the auto-filled one swaps it or takes it off.
  - **Timing:** typing waits for a 500 ms pause, so the controls don't open and close under the cursor. Picking a suggestion or leaving the field fills at once. Continue, Preview, Copy image and Create PDF settle any pending row first.
  - **Never overridden:** anything the user did in the warranty controls (tick, untick, a length, Apply to all, Undo).
  - **Rows that arrive with content:** a product that comes with a warranty (restored draft, Duplicate) counts as chosen. Products that come with a name aren't filled unless the name changes.
  - **Hand-over (D10):** `prefillReceiptFromAgreement` marks the new product in `receipt.warrantyAutoFillIds`. That field isn't saved with the draft, and it's cleared by Reset and Duplicate. The product fills as soon as a past sale is known, including when the server list arrives after the page opens.
  - Deviation: the plan put this state in `ProductRow`. It lives in a page-level composable instead, so it can tell typing from other changes and settle before printing. It still isn't saved or sent.
- **`WarrantyField.vue`:** the hint "Filled from the last sale of this product", inside an always-present `role="status"` region.
- **`AutocompleteInput.vue`:** new `select` and `blur` events. Existing events are unchanged.
- **`ReceiptHistoryPanel.vue`:**
  - a badge on each receipt with a warranty: green "Under warranty · until …" with the latest end, or neutral "Warranty ended"
  - the details show each product's line with how long is left
  - the badge sits on its own line under the customer line, because next to the number it ran under the buttons on a phone
- **`CustomerDetailPage.vue`:** a "Warranties" card between Agreements and Receipts, shown only when there is one.
  - Running warranties come first, soonest to end at the top, with a badge such as "Until 13-06-2027 · 182 days left".
  - Ended ones are folded behind "Show ended (n)" (`aria-expanded`).
  - "No warranty is running now." shows when every warranty has ended.
- **Strings (en/km):** `warranty.autoFilled`, `warranty.left.*`, `history.warranty*` and `customers.warrant*` / `showEnded` / `hideEnded` / `noActiveWarranties`.

Changed existing tests (additive shapes):
- `useReceiptHistory.test.js`: the interface list gains `lastWarranties`.
- `remoteReceiptHistory.test.js`: names now come from `productNameDetails`.

Verification:
- **Vitest:** 525 (488 + 37). New files:
  - `features/warrantyAutoFill.test.js` (23)
  - `features/warrantyExtras.test.js` (7)
  - `features/warrantyCustomer.test.js` (4)
  - 3 more in `remoteReceiptHistory.test.js`
- **Pest:** 451 (447 + 4 in `ReceiptWarrantyTest`). Pint is clean.
- **Browser-only check in headless Edge, 17 pass:**
  - nothing opens mid-typing; it fills after the pause, with the hint
  - renaming takes it off; a picked suggestion fills at once
  - a length picked by hand is kept
  - dark, phone and Khmer
  - history badges and lines in light, dark, phone and Khmer
- **API mode end-to-end** on the isolated pair, 13 pass:
  - product names carry the map, and the server's last warranty is filled
  - history badges, running and ended
  - the customer API and card, Show ended, and the phone layout
  - **hand-over:** "Create receipt" on a handed-over agreement fills the model's last warranty
- **Fixed after screenshots:**
  - the history badge ran under the buttons on a phone; it now wraps
  - on a phone, the customer card squeezed the product name; the badge now moves to its own line
  - "Show ended" ignored its font classes (the `button { font: inherit }` gotcha)
- **No-warranty receipts:** still 0 different pixels in all 14 captures, PDFs identical.

### W5: verification (2026-12-13)

Everything from every phase was run again on the final code.

- **Vitest:** 536 pass, against 396 before this feature. Pest: 451, against 367. Pint is clean and the build is clean. These are the numbers after the review fixes below.
- **No visible change without a warranty:** compared with a build that has no warranty code (headless Edge, pixelmatch).
  - 0 different pixels in all 14 captures: Standard and Elderly × A4/A5/A6 × en/km, with drafts saved before warranties existed and with `warranty: null`.
  - The PDFs are identical apart from CreationDate/ID.
- **Browser-only build in headless Edge:**
  - W1 editor and captures: 3 runs out of 3 after a fix to the script. It used to rename each PNG download in place, which raced with Edge.
  - W3 conditions: 13 pass.
  - W4 auto-fill and history, in light, dark, phone and Khmer: 17 pass.
- **Keyboard pass (new), 10 pass:**
  - Tab reaches the tick box from the row; Space ticks it and moves the cursor to the number
  - Tab goes number → unit → chips (one stop) → Apply to all; arrows pick a chip and focus follows it
  - Enter in the number box adds a row
  - Space unticks it; chips show a focus ring
- **API mode on the isolated pair, each phase's script on a freshly reset `receipt_pdf_test`:**
  - **W2, 12 pass:** server end dates, the printed server date, the image re-rendered from history, Duplicate, offline → PDF → sync with the same end dates, and the Today page image.
  - **W3, 12 pass:** conditions from Shop settings and Business info, the old text when re-downloaded, the new text on a new receipt, and staff read-only with the server refusing their change.
  - **W4, 13 pass:** auto-fill from the server, history badges, the customer card (with the phone layout), and hand-over.
  - The W3 and W4 logs above once said 13 and 14; those were miscounts, now corrected.
- **Dark mode in API mode:** editor rows with the hint, summary rows, Business info, history, the Shop settings card and the customer card all look right.

Fixed in W5:
- **Typing a count, then picking the unit, lost the typed count.** For example, 90 typed while the unit was months, then Days, gave 60 days: the box was brought into range for months when it lost focus. `WarrantyField` now remembers what was typed before that clamp, and a unit picked right after uses it, so 90 then Days gives 90 days. Any other change forgets it. 2 Vitest cases were added.

- **An independent review of all the warranty code** found four more bugs. I confirmed each before fixing it. Each fix has a test, and each test fails without its fix.
  1. **Ticking "Warranty" just after typing a name sold before left it unticked.** Pressing the box moves focus out of the name field, which fills the last sale's warranty at once, so the click that followed flipped it off again. Reproduced in Edge by clicking the box, clicking its label and tapping it on a phone. `WarrantyField` now records whether the warranty was on when the pointer pressed it, and the click means the opposite of that. A fill that lands in between is kept, with its length and the cursor in the count. The reverse also holds: renaming to a new product, then clicking at once, leaves it unticked. A key press clears the record, so Space works as before. 4 Vitest cases, plus a scratchpad Edge check (`w5-tickrace.mjs`, 5 cases).
  2. **A receipt made offline dropped out of auto-fill once it synced,** until the receipt page was opened again, and so did its product names in suggestions. A successful sync now keeps its products as a recent sale and remembers their names, like an online save. 1 Vitest case.
  3. **The PDF could print a warranty the server never got.** A hand-over product still waiting for a past sale could be filled in during the save, after the request had gone (for example, when the product-names reply landed late). `useWarrantyAutoFill` has a new `finish()`: it fills names waiting on the pause and ends the hand-over wait. `createPdf` calls it once the checks pass, so the receipt is made exactly as shown. 2 composable cases and 1 page case.
  4. **The customer card's rows could share a key,** when one receipt listed the same product twice with the same length. The key now uses the row's place in the server's list. 1 Vitest case.
- The review also checked these and found nothing wrong:
  - end dates: app against server for every day of 2023–2026 × all units and counts, in three time zones, with 0 differences
  - validation parity, and the `Rule::forEach` per-item rules
  - receipts without a warranty: the same request body as before
  - the conditions snapshot on every path
  - no `v-html`, and no user text read as an i18n message
  - Trash excluded from every query
- **After the fixes,** every check was run again:
  - the browser-only checks (W1, W3, W4, keyboard, the Edge tick checks)
  - the API-mode runs (W2, W3, W4, customer page), each on a fresh test database
  - the pixel comparison: still 0 different pixels in all 14 captures

Known and left as it was: on Elderly A6, the product table is wider than its card. This predates the warranty work, and a receipt without a warranty shows it the same way.
