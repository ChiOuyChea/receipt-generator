# Plan: Installment Agreements, Payment Records & API Backend

> Status: **Phases 0–6 done** (Phases 4–6 on 2026-12-09, see §12) · not built (by choice): reports, Telegram alerts · All open items confirmed 2026-12-08 (§11)
> Source brief: `CLAUDE.md` · Decisions from the grill session are logged in §1.
> Then: **Phase 7** (list alignment, payment schedule and next payment date, model and price auto-fill) is done (2026-12-11), see `plan-phase7-schedule-and-list.md`.
> UI/UX mockups: "Agreements & Payments UI" design canvas: https://claude.ai/artifact/E4QopzgS9KgTymCHeg8LHR (private until shared)

---

## 0. Summary

- **Agreements**: installment terms rendered in the **exact Khmer format** from `CLAUDE.md`, filled in per buyer. Full CRUD plus copy-as-image, PDF and share. Starts as **Draft** and moves to **Approved/Active** once everyone agrees. A **blank template** can be shared before buyer details exist.
- **Payments**: flexible amounts against approved agreements. **Amount and Date** are required; Method, Note and a **transfer-slip photo** are optional. Full CRUD, and each payment produces a **payment confirmation image** (clause 1 promises one).
- **Lifecycle** follows the clauses: Paid in full and delivery deadline (clause 2), inactivity reminder and termination (clause 4), refund (clause 5), cancel.
- **Backend**: a new **Laravel 12 API in `api/`** with **PostgreSQL** and Sanctum login for an **owner and staff**. Receipt history and shop info move to the API as well. The in-progress receipt draft and device preferences stay in the browser.
- **Zero-breakage rollout**: everything API-backed sits behind `VITE_API_ENABLED`. Until it's switched on, the app behaves **exactly as today**. Browser data is imported once and **never deleted automatically**.
- 7 phases (0–6). Each phase ships on its own.

---

## 1. Decisions log (grill session)

| # | Topic | Decision |
|---|---|---|
| 1 | Storage | Laravel API + database. Code in `api/` in this repo. **PostgreSQL**. |
| 2 | Login | **Owner + staff** accounts (Sanctum SPA cookie auth). |
| 3 | What moves to the API | **Everything**: agreements, payments, receipt history, shop info. (The receipt *draft* and device settings stay local; see §4.2.) |
| 4 | Title blank `លក្ខខណ្ឌនៃការបង់រំលោះ ___` | Its own field that **follows Model** until edited. |
| 5 | Statuses | Draft → Active (Approved) → **Paid in full** (with delivery due date), plus **Terminated**, **Refunded**, **Cancelled**. |
| 6 | End of delivery countdown | **"Mark handed over" date** on Paid in full (not a separate status). Offers **Create receipt** with the delivery fee. |
| 7 | Editing after approval | **Locked**. Revert to Draft only while there are **0 payments**. Phone corrections allowed and logged. |
| 8 | Draft → Approved | **Approve dialog**: completeness check, consent confirmation, approval date, **optional first payment** in the same step. |
| 9 | Payment fields | Amount\*, Date\*, **Method**, **Note**, **Slip photo**. |
| 10 | Document extras | **Header** (logo + shop) and **footer** (agreement no. + date). Body text unchanged. |
| 11 | Staff limits | **Owner-only: delete/restore records** (agreements, receipts), plus shop info and team management. Staff can do everything else. |
| 12 | Receipt numbers | First receipt of the day unchanged (`ChiOuy-20261208`). Later ones get **`-2`, `-3`** from the server. |
| 13 | Buyer read-only link | **Later phase** (Phase 6). |
| 14 | Hosting | Vue app and API on **one domain** (same origin). Sanctum SPA cookie auth, no CORS setup. |
| 15 | Khmer wording | Draft wording in §3.1, §3.6 and §3.7 **accepted**. All of it lives in `km.json` and the template record, so it can change without code changes. |
| 16 | Delivery days | Whole number, **1–365, default 7**. |
| 17 | Agreement number | `AGR-0001` assigned **at draft creation**. Gaps from deleted drafts are acceptable. |
| 18 | Riel payments | **Note only** for now. KHR amounts stay in Phase 6. |
| 19 | Imported receipts | Attributed to **the user who runs the import**, stored as `created_by` = that user and `origin = legacy_import` (§4.4). |

Defaults I chose and you confirmed with decisions 14–19 (still open to change):

| Topic | Default | Why |
|---|---|---|
| Overpayment | **Blocked**: amount ≤ remaining, with a "Pay remaining $X" quick chip | Price is fixed. Over-collecting would create refunds. |
| Payment date | Not in the future. **Warn** (don't block) if before the approval date | Back-dating is common; a warning is enough. |
| Money storage | **Integer cents** everywhere new | Avoids float drift (0.1 + 0.2). |
| Agreement number | `AGR-0001` sequential, assigned when the draft is created | Drafts can be shared with a reference. Gaps from deleted drafts are acceptable. |
| Currency | **USD only** (template says `$`). Riel payments go in the Note. | KHR plus exchange rates can come later. |
| Delivery days in text | **Khmer digits** (e.g. `៧`) to match `៣ ខែ` / `៧ ថ្ងៃ` in the clauses. Money in Western digits. | Reads naturally. |
| Router | `vue-router` with **hash history** | No server rewrite rules needed. Deep links work. |
| Delete | **Soft delete** with Trash (owner restores or purges) | Financial records shouldn't disappear on one click. |
| Agreements offline | **Read-only cache.** Writes need a connection. | Numbering, balances and staff concurrency need the server. |

---

## 2. Findings in the current app that shape the plan

| Finding | Where | Impact / fix |
|---|---|---|
| One page, no router | `src/App.vue` → `ReceiptPage.vue` | Add router + app shell. Receipts stays at `/`. |
| All data in localStorage (draft, settings, business info with logo as data URL, history capped at **50**, locale) | `stores/*`, `useReceiptHistory.js` | Repository layer: local adapter (today) and API adapter. |
| `_initPersistence()` for all 3 stores is called **inside `ReceiptPage`** | `ReceiptPage.vue` | If another route opens first, shop-info edits wouldn't persist. **Move to app bootstrap.** |
| PDF capture **removes every stylesheet** and injects one CSS string picked by `template === 'elderly' ? … : standard` | `usePdfGenerator.js → preparePdfClone` | New documents need their own capture CSS. Add a **CSS registry** whose default keeps today's behaviour. |
| Capture CSS is duplicated (component scoped CSS **and** a string in the generator) | `ReceiptPreview*.vue` + generator | New documents use **one CSS source** shared by screen and capture. |
| PDF slices one tall image into pages, so a line can be cut at a page break | `generatePdf` | Agreements: A4, one page. Confirmations: **page sized to content**. |
| Copy image uses only `ClipboardItem`, so Firefox and older Safari show "Copy failed" | `copyAsImage` | Add **fallback**: Web Share (mobile) → download PNG. |
| No wait for fonts before capture, so the first export can render with a fallback Khmer font | generator | Await **`document.fonts.ready`** before capture. |
| Receipt number `ChiOuy-YYYYMMDD` repeats every day; prefix hard-coded | `receiptStore.createReceiptNumber` | Server-assigned suffix (Decision 12). Prefix moves to shop settings, default `ChiOuy`. |
| Money as floats parsed from strings | `utils.toNumber`, stores | New features use cents. Existing receipt math untouched. |
| No tests, no test runner | `package.json` | Add **Vitest** (frontend) and **Pest** (API). |
| Tailwind v4 scans project files automatically | `style.css` | **Exclude `api/`** from Tailwind source detection (PHP files and vendor). |

---

## 3. Domain model and business rules

### 3.1 Agreement lifecycle

```
            approve (+ optional 1st payment)          balance hits $0 (automatic)
  DRAFT ────────────────────────────────▶ ACTIVE ─────────────────────────────▶ PAID IN FULL
    │  ◀──────── revert (0 payments) ────────┘ │  ◀── payment edited/deleted ───────┘   │
    │                                          │       (automatic, if not handed over) │ mark handed over
    │ cancel                                   │ terminate (clause 3/4)                ▼ (date; ends countdown)
    ▼                                          ▼                                  HANDED OVER (badge on Paid)
 CANCELLED                               TERMINATED            refund (clause 5) ◀── ACTIVE / PAID (not handed over)
                                                                     ▼
                                                                 REFUNDED
  Closed states (Cancelled / Terminated / Refunded) → "Reopen" (reason required, logged)
  Any state → Trash (owner only, soft delete, restorable)
```

| Transition | Trigger | Who | Guard |
|---|---|---|---|
| Draft → Active | Approve | Owner, Staff | All required fields valid, consent ticked, approval date ≤ today |
| Active → Draft | Revert to draft | Owner, Staff | **0 payments** |
| Active → Paid in full | Automatic | System | Sum of payments = total price. Stores the final payment's date as `paid_in_full_on`. |
| Paid → Active | Automatic | System | A payment edit/delete brings the balance above $0. **Blocked if handed over** ("Undo hand-over first"). |
| Paid: set/clear hand-over | Mark handed over / Undo | Owner, Staff | Status = Paid in full |
| Active → Terminated | Terminate | Owner, Staff | Reason **Inactivity (clause 4)** or **Buyer withdrew (clause 3)**. Payments kept, not refunded. Warns if clause 4 isn't yet eligible. |
| Active/Paid → Refunded | Refund | Owner, Staff | Clause 5. Refund amount defaults to the total paid. Not allowed after hand-over. |
| Draft / Active with 0 payments → Cancelled | Cancel | Owner, Staff | Note optional |
| Closed → previous state | Reopen | Owner, Staff | Reason required |
| Any → Trash / restore | Delete / Restore | **Owner** | Soft delete. Payments go with the agreement. |

Status labels (Khmer to be confirmed by you): Draft · សេចក្តីព្រាង / Active · កំពុងបង់ / Paid in full · បានបង់គ្រប់ / Handed over · បានប្រគល់ / Terminated · បានបញ្ចប់ / Refunded · បានបង្វិលប្រាក់ / Cancelled · បានលុបចោល.

### 3.2 Agreement fields

| Field | Required to approve | Rules |
|---|---|---|
| `number` | auto | `AGR-0001` (prefix in shop settings), allocated race-free on the server |
| `title` | ✔ | ≤ 120 chars. **Follows `model`** until the user edits it (`title_is_custom`). |
| `model` | ✔ | ≤ 120 chars |
| `total_price` | ✔ | > 0, ≤ $1,000,000, 2 decimals, stored as cents. **Excludes delivery fee** (text says so). |
| `buyer_name`, `buyer_phone` | ✔ | Phone: digits, spaces, `+`, `-`, 8–20 chars. A normalized copy is kept for search. |
| `seller_name`, `seller_phone` | ✔ | Default from shop settings. **Snapshot per agreement**, so later shop changes don't rewrite old agreements. |
| `delivery_days` | ✔ | Integer 1–365. Default from shop settings (suggest 7). |
| `internal_note` | – | Never printed |
| `template_version` | auto | Latest version at creation. Drafts may upgrade; approved agreements never change. |

**After approval** only these stay editable: `buyer_phone`, `seller_phone`, `internal_note`. Each change is logged.

### 3.3 Derived values (computed by the API, returned with each agreement)

- `total_paid`, `remaining`, `progress_pct`, `payment_count`, `last_payment_on`
- `delivery_due_on` = `paid_in_full_on` + `delivery_days`. `delivery_overdue` when today > due and not handed over.
- **Inactivity (clause 4)**, using calendar months in **Asia/Phnom_Penh**:
  - `activity_anchor` = latest of (last payment date, approval date, last *buyer replied* date)
  - `reminder_due` when anchor + 3 months ≤ today and no reminder sent since the anchor
  - `awaiting_reply` for 7 days after `reminder_sent_on` (shows "n days left")
  - `termination_eligible` when today > reminder + 7 days with no payment or reply since
- `attention[]` = any of: `reminder_due`, `awaiting_reply`, `termination_eligible`, `delivery_due_soon` (≤ 2 days), `delivery_overdue`

### 3.4 Payment rules

| Rule | Detail |
|---|---|
| Amount | > 0 and ≤ remaining. When editing: ≤ remaining + this payment's old amount. Stored as cents. |
| Date | ≤ today. **Warning** if before the approval date. |
| When allowed | Add: status Active. Edit/Delete: Active or Paid (Paid → Active automatically if the balance reopens; blocked after hand-over). Locked in closed states. |
| Method | Cash · ABA · ACLEDA · Wing · Other (free text) |
| Slip photo | jpg/png/webp, resized in the browser (max 1600 px), **≤ 2 MB**. Private storage, served only to signed-in users. One per payment. |
| Double submission | The client generates the payment ID (UUID), so a retried request **never records twice**. Soft warning if the same amount and date already exist on this agreement. |
| Concurrency | Server takes a **row lock** on the agreement while writing, so two staff can't overpay at the same time. |
| History | Soft delete. Every create/edit/delete goes to the **activity log** with before/after values and who did it. |
| Numbering | "Payment #N" is computed from date order, not stored, so back-dated payments renumber correctly. |

### 3.5 Agreement document

- **Template text is a versioned constant** in the frontend (`v1` = the current `CLAUDE.md` text, including `មិនរួមបញ្ចូលថ្លៃសេវាដឹក`). Each agreement stores its `template_version`, so **wording changes never alter terms someone already agreed to**. You already changed the text once during planning, which is exactly the case this handles.
- **Layout**: header (logo, shop name, address, phone) → **exact body text** → footer.
- **Blanks**: show the filled value, or a **dotted line of fixed width** that can be handwritten on when printed.
- **Formatting**: price `$1,200.00`. Buyer/seller as `Name — Phone`. Delivery days in Khmer digits. Dates `dd-mm-yyyy` (same as the elderly receipt).
- **Modes**:
  - *Blank template*: no data at all. An optional toggle "Include seller & delivery days" is **off by default**, per the brief.
  - *Partial draft*: filled fields shown, missing ones as blanks. Useful for quoting a model and price before buyer details.
  - *Filled*: draft or approved.
- **Footer**: Draft → `សេចក្តីព្រាង · AGR-0007`. Approved → `AGR-0007 · បានយល់ព្រម 08-12-2026`. Blank → `លេខ ________ · កាលបរិច្ឆេទ ________`.
- **Paper**: always **A4 portrait, one page** (independent of the receipt paper-size setting).
- **Khmer rendering**: no `letter-spacing` or `text-transform` on Khmer text (they break subscript shaping in html2canvas). Wait for fonts to load before capture.

### 3.6 Payment confirmation and statement (gap: clause 1 promises both totals after every payment)

- **Confirmation card** (Khmer, ~480 px wide image): shop header · `បញ្ជាក់ការបង់ប្រាក់` · agreement no. · model · buyer · payment date · **amount this time (លើកទី N)** · **total paid** · **remaining** · progress bar. When remaining = $0: `បានបង់គ្រប់ចំនួន · ប្រគល់ទំនិញមុនថ្ងៃ dd-mm-yyyy`.
- **Statement**: every payment with a running balance, for disputes or when the buyer asks.
- Outputs: **Copy image** (primary), **Share** (mobile, Telegram), **PDF** (one page sized to content).

### 3.7 Clause 4 reminder message (draft wording, please review)

> សួស្តីបង {buyer}។ យើងមិនទាន់ទទួលបានការបង់ប្រាក់សម្រាប់ {model} រយៈពេល ៣ ខែហើយ (នៅសល់ ${remaining})។ សូមបង់ប្រាក់ ឬឆ្លើយតបមកវិញ មុនថ្ងៃ {deadline}។ បើមិនដូច្នោះទេ កិច្ចព្រមព្រៀងនឹងត្រូវចាត់ទុកថាបានបញ្ចប់ តាមចំណុចទី៤។ សូមអរគុណ!

**Copy message** → **Mark reminder sent** (records the date and starts the 7-day window) → **Buyer replied** (records a note and resets the clock) or **Terminate** once eligible.

---

## 4. Architecture

### 4.1 Repository layout

```
/                       existing Vue app (location unchanged)
├── src/
│   ├── router/                    routes + guards
│   ├── api/                       http client, endpoint modules, adapters
│   ├── layouts/AppShell.vue       top nav (desktop) / bottom tabs (mobile), global actions
│   ├── features/
│   │   ├── auth/                  login page, session store, guards
│   │   ├── agreements/            pages, components, documents/templates (v1), status rules
│   │   ├── payments/              list, form dialog, slip upload, success sheet
│   │   └── settings/              shop info, team, trash, import/export
│   ├── components/receipt/        existing (kept)
│   └── components/ui/             existing + new primitives
└── api/                           NEW: Laravel 12 application
```

### 4.2 Frontend

**New dependencies**: `vue-router@4`, `axios` (handles Sanctum CSRF cookies), `@tanstack/vue-query` (caching, retries, background refresh, optimistic updates, offline read cache). Dev: `vitest`, `@vue/test-utils`.

**What stays local vs moves to the API**

| Data | Where | Why |
|---|---|---|
| Receipt **draft** (products in progress) | localStorage (unchanged) | Instant autosave, per device, works offline |
| Device prefs (template, paper size, dark mode, locale) | localStorage (unchanged) | Per-device by nature |
| Receipt **history** | API | Shared across devices and staff |
| Shop info + logo | API (cached locally for instant render and offline) | One shop identity everywhere; seller defaults for agreements |
| Agreements, payments, activity | API (read cache offline) | Shared, audited |

**Routes** (hash history)

| Path | Screen | Guard |
|---|---|---|
| `#/login` | Login | guest |
| `#/` | Receipts (existing page) | auth* |
| `#/agreements` | Agreements list + dashboard | auth |
| `#/agreements/new` | Editor (new draft) | auth |
| `#/agreements/:id` | Agreement detail (Payments / Document / Activity tabs) | auth |
| `#/agreements/:id/edit` | Editor (draft only, phone corrections when approved) | auth |
| `#/settings/shop` | Shop info and defaults | auth (edit: owner) |
| `#/settings/team` | Staff accounts | owner |
| `#/settings/trash` | Deleted agreements and receipts | owner |
| `#/settings/data` | Import from this browser · Export | auth (export: owner) |
| `#/s/:token` | *Phase 6:* buyer read-only page | public |

\* When `VITE_API_ENABLED=false`, Receipts needs no login and behaves exactly as today.

**Data layer**
- `http` client interceptors: **401** → login (remembers where you were) · **419** → refresh CSRF and retry once · **403** → "You don't have permission" toast · **409** → conflict dialog ("Changed by Dara 2 min ago. Reload?") · **422** → field errors mapped onto inputs · network error → offline banner.
- **Adapters**: `useReceiptHistory()` and `useBusinessInfoStore()` keep their **public interface and data shape** (camelCase). Only their internals switch between the local adapter (today) and the API adapter, so `ReceiptPage`, `ReceiptHistoryPanel` and `ReceiptHeader` don't need rewrites.
- **Optimistic updates** for payments (instant list and balance update, rolled back on error).
- Agreements use `lock_version` (optimistic locking) to detect concurrent edits.

**Bootstrap fixes**: call `_initPersistence()` for all stores from `main.js`, once.

**UI primitives to add** (same look as the current `Button`, `Card` and `Input`): Dialog (focus trap, Esc), ConfirmDialog, Sheet (mobile bottom sheet), Tabs, Badge, Progress, Skeleton, EmptyState, MoneyInput (`$`, decimals, numeric keypad), Textarea, Segmented/Chip group, FileDrop (camera on mobile), Toast with **Undo** action (additive prop).

**`usePdfGenerator` (additive only)**
1. Capture-CSS **registry**: `standard`, `elderly` (unchanged), `agreement`, `payment-confirmation`, `statement`. Unknown keys fall back to `standard`, as today.
2. Await `document.fonts.ready` before capture.
3. Optional **fit-to-content** page height (confirmations, statements).
4. Copy fallback chain: Clipboard (promise-based `ClipboardItem`, keeps the click gesture on iOS) → **Web Share** with file (mobile) → **download PNG**.
5. Existing call sites keep identical arguments and output.

### 4.3 Backend (`api/`)

- **Stack**: Laravel 12 · PHP 8.3 · PostgreSQL 16 · Sanctum (SPA cookie, httpOnly) · `spatie/laravel-activitylog` (audit) · Pest (tests) · Pint (style).
- **Layers**: thin Controllers → **Form Requests** (validation) → **Actions** (`ApproveAgreement`, `RecordPayment`, `UpdatePayment`, `TerminateAgreement`, `RefundAgreement`, `MarkHandedOver`, `AllocateNumber`, `ImportLegacyReceipts`, …) in DB transactions → Eloquent models. **Policies** for permissions. **API Resources** for output.
- **Conventions**: money as `bigint` cents · dates as `DATE` · app timezone **Asia/Phnom_Penh** · UUID primary keys (client-generated for payments and offline receipts) · `/api/v1` prefix · JSON errors `{message, errors{field:[…]}}`.
- **Auth**: username + password (a phone number works as a username; staff may have no email). Login rate-limited to 5/min. Owner created with an artisan command (`app:create-owner`). Owner creates staff, resets passwords and deactivates accounts. No public sign-up.
- **Deployment assumption**: SPA and API on the **same origin** (nginx sends `/api` and `/sanctum` to Laravel, everything else to `dist/`), so cookie auth works without CORS. Dev: Vite proxy `/api` and `/sanctum` → `localhost:8000`. *If you host them on different domains, switch to Sanctum tokens. See open items.*
- **Backups**: nightly `pg_dump` + storage folder, 30-day retention. Owner can export everything as JSON/CSV.

### 4.4 Database schema (PostgreSQL)

**users**: id · name · username (unique) · password · role (`owner`|`staff`) · is_active · last_login_at · timestamps

**shop_settings** (single row): shop_name · shop_address · shop_phone · logo_path · receipt_number_prefix (default `ChiOuy`) · agreement_number_prefix (default `AGR`) · default_delivery_days (default 7) · timestamps

**number_counters**: key (`agreement` | `receipt:YYYYMMDD`) · last_value. Read with `SELECT … FOR UPDATE` so concurrent creates can't clash.

**receipts**: id (uuid) · receipt_number (indexed, **not unique**; imported or offline history may repeat) · issued_on (date) · template_type · customer_name · phone · delivery_address · delivery_service · delivery_service_custom · delivery_fee_cents · discount_cents · fixed_total_cents (nullable) · notes · subtotal_cents · total_quantity · final_total_cents · origin (`app`|`offline`|`legacy_import`) · legacy_client_id (unique, nullable; makes import idempotent) · agreement_id (nullable FK) · created_by · timestamps · deleted_at

**receipt_items**: id · receipt_id (FK) · position · name (indexed, feeds product autocomplete) · quantity (numeric) · unit_price_cents

**agreements**: id (uuid) · number (unique) · status (`draft`|`active`|`paid`|`terminated`|`refunded`|`cancelled`, CHECK) · template_version · title · title_is_custom · model · total_price_cents (CHECK ≥ 0) · buyer_name · buyer_phone · buyer_phone_normalized · seller_name · seller_phone · delivery_days · internal_note · approved_on · approved_by · paid_in_full_on · handed_over_on · handed_over_by · reminder_sent_on · buyer_replied_on · closed_on · close_reason (`inactivity`|`buyer_withdrew`|`seller_refund`|`cancelled`) · close_note · refund_amount_cents · receipt_id (nullable) · share_token + share_enabled (*Phase 6*) · lock_version · created_by · updated_by · timestamps · deleted_at

**agreement_payments**: id (uuid, client-generated) · agreement_id (FK) · amount_cents (CHECK > 0) · paid_on (date) · method (nullable) · method_other · note · slip_path (private disk) · created_by · updated_by · timestamps · deleted_at

**activity_log** (spatie): subject · event · causer · properties (jsonb before/after) · created_at

**Indexes**: agreements(status, deleted_at) · agreements(buyer_phone_normalized) · **pg_trgm** GIN on agreements(number, title, model, buyer_name) and receipts(receipt_number, customer_name) for fast search · agreement_payments(agreement_id, paid_on) · receipts(issued_on).

List queries compute `total_paid` and `last_payment_on` with one aggregate subquery (no N+1 queries).

### 4.5 API endpoints (`/api/v1`)

| Area | Endpoints |
|---|---|
| Auth | `GET /sanctum/csrf-cookie` · `POST /auth/login` · `POST /auth/logout` · `GET /me` (user, role, permissions) · `PUT /me/password` |
| Shop | `GET /shop` · `PUT /shop` (owner) · `POST /shop/logo` · `DELETE /shop/logo` (owner) |
| Team | `GET/POST /users` · `PATCH /users/{id}` (role, active) · `POST /users/{id}/reset-password` (owner) |
| Receipts | `GET /receipts?search&cursor` · `POST /receipts` (server assigns number; offline items send `client_number`) · `GET /receipts/{id}` · `DELETE /receipts/{id}` + `POST /receipts/{id}/restore` (owner) · `GET /receipts/next-number` · `GET /receipts/product-names?q` |
| Import | `POST /import/receipts` (batch, idempotent by legacy id) · `POST /import/shop` (owner) |
| Agreements | `GET /agreements?status&attention&search&sort&cursor` · `GET /agreements/summary` (KPIs + counts) · `POST /agreements` · `GET /agreements/{id}` · `PUT /agreements/{id}` (with `lock_version`) · `POST /agreements/{id}/duplicate` · `DELETE` + `POST …/restore` (owner) |
| Transitions | `POST /agreements/{id}/approve` (`approved_on`, optional `first_payment`) · `/revert-to-draft` · `/reminders` · `/buyer-replied` · `/terminate` · `/refund` · `/cancel` · `/reopen` · `POST`/`DELETE /agreements/{id}/hand-over` |
| Payments | `GET /agreements/{id}/payments` · `POST /agreements/{id}/payments` (multipart, idempotent ID) · `PUT /payments/{id}` · `DELETE /payments/{id}` · `POST`/`DELETE /payments/{id}/slip` · `GET /payments/{id}/slip` (auth stream) |
| Other | `GET /agreements/{id}/activity` · `GET /customers/suggestions?q` (names and phones from agreements and receipts) · `GET /trash` (owner) · `GET /export` (owner) |

State changes are **explicit command endpoints**, not generic `status` updates, so each one carries its own validation, permission and audit entry.

### 4.6 Permissions

| Action | Owner | Staff |
|---|:-:|:-:|
| Create receipts, view history, re-download | ✔ | ✔ |
| Create/edit draft agreements, duplicate, share/copy/PDF | ✔ | ✔ |
| Approve, revert to draft | ✔ | ✔ |
| Record / edit / delete payments (all logged) | ✔ | ✔ |
| Reminders, buyer replied, hand-over, terminate, refund, cancel, reopen | ✔ | ✔ |
| **Delete / restore agreements & receipts (Trash)** | ✔ | – |
| **Edit shop info and defaults** | ✔ | – (read-only) |
| **Manage staff accounts, export all data** | ✔ | – |

The server enforces everything through Policies. The UI hides what you can't do (from `GET /me` permissions).

---

## 5. UX / UI design

*Visual drafts are on the design canvas. This section is the written spec.*

### 5.1 Navigation

- **Desktop**: a slim top bar: logo · **Receipts** · **Agreements** · (right) language · dark mode · user menu (name/role, Shop settings, Team\*, Trash\*, Import/Export, Log out). \*owner. The three global buttons now in the Receipts header move here, with the same functions.
- **Mobile**: **bottom tab bar** (Receipts · Agreements · More) and a **floating action button** for the main action on each screen (New agreement / Record payment).
- Same visual language as today: amber `#FFB22C` primary, brown `#854836` secondary, cream `#fff8ed` surfaces, `#eadfce` borders, Kantumruy Pro, rounded-lg cards, dark mode.

### 5.2 Agreements list (home of the feature)

- **Header**: "Agreements" · secondary **Blank template** · primary **New agreement** (shortcut `N`).
- **KPI cards (4)**: Outstanding balance · Collected this month · Active agreements · **Needs attention** (click to filter).
- **Attention strip** with clickable chips: "3 need a reminder · 1 can be terminated · 2 deliveries due this week".
- **Filters**: status tabs with counts (All · Draft · Active · Paid · Closed), search (buyer, phone, model, AGR no.; shortcut `/`), sort (Recent activity · Remaining high→low · Longest inactive).
- **Rows**: AGR no. + status badge · buyer name and phone · model · **progress bar** "$350 of $1,000 · $650 left" · last payment "12 days ago" · attention badge (e.g. "Reminder due", "Deliver by 15 Dec"). An inline **+ Payment** button on active rows is the fastest path.
- **Empty state**: short explanation + **Create first agreement** + **Share blank template**.
- Skeleton rows while loading. "Offline: showing last synced data" banner when offline.

### 5.3 Agreement editor (create / edit draft)

- **Desktop split view**: form on the left, **live A4 document preview** on the right. Focusing a field **highlights its blank** in the preview.
- **Form sections**:
  1. *Product*: Model · Title (shows a "linked to model" chip; typing unlinks it, ↺ relinks) · Total price (MoneyInput, hint "excludes delivery fee") · Delivery days (stepper + presets 3 / 7 / 14).
  2. *Buyer*: Name (autocomplete from past agreements and receipts, showing phone) · Phone (`tel` keypad).
  3. *Seller*: prefilled from shop info, with "Reset to shop info".
  4. *Internal note* (not printed).
- **Completeness meter**: "5 of 7 filled. Approve unlocks when complete." Missing fields listed.
- **Autosave** (debounced) with a "Saved · just now" indicator, the same "Draft saved" pattern the receipt page uses. The draft record is created on the first meaningful input, so no empty drafts pile up.
- **Footer**: **Share preview ▾** (Copy image / PDF / Share) · **Approve…** (disabled with a tooltip listing missing fields).
- **Mobile**: one column, sticky bottom bar [Preview] [Approve], preview as a full-screen sheet.

### 5.4 Agreement detail

- **Header**: back · `AGR-0007` + status badge · model · buyer. Actions: **Copy image · PDF · Share** · ⋯ menu (Edit / Correct phone · Duplicate · Revert to draft · Cancel · Terminate · Refund · Reopen · Delete\*).
- **Status stepper**: Draft → Approved → Paid in full → Handed over. Closed states show as an end pill.
- **Contextual primary button**:

  | State | Primary action | Also shown |
  |---|---|---|
  | Draft | **Approve agreement** | Edit, Share preview |
  | Active | **Record payment** (`P`) | Reminder panel when due |
  | Paid, not handed over | **Mark handed over** | "Deliver by 15 Dec · 3 days left" countdown |
  | Handed over | **Create receipt** / View receipt | – |
  | Closed | **Reopen** | Reason and date |

- **Balance card**: Total · Paid · **Remaining** (largest) · progress bar · n payments · last paid n days ago.
- **Reminder panel** (clause 4): "No payment for 3 months (since 02 Sep)" → [Copy reminder message] [Mark reminder sent] → "Reminder sent 05 Dec · 4 days left" → [Buyer replied] [Terminate (from 12 Dec)].
- **Tabs**:
  - *Payments*: rows show date · amount · method icon · note · slip thumbnail · **balance after** · recorded by. Row actions: Copy confirmation · Edit · Delete. Header: [Record payment] [Statement ▾].
  - *Document*: the rendered agreement with share actions.
  - *Activity*: timeline (created · approved · payment $50 by Dara · reminder sent · phone corrected …).

### 5.5 Dialogs

- **Approve agreement**: required-fields checklist (✓ each, link "Fix in editor" if anything is missing) · approval date (today) · **required tick** "The buyer has read and agreed to all terms" · **Record first payment now** toggle (**on** by default, since clause 6 makes the first payment the acceptance) with amount, date, method, note, slip · warning "Terms lock after approval; revert is possible only while there are no payments" · [Approve & record payment].
- **Record / edit payment** (bottom sheet on mobile): big amount field (autofocus, numeric keypad) · quick chips `$10 $20 $50 $100` + **Remaining $650** · live line "After this payment: paid $400 · remaining $600 (40%)", or 🎉 "This completes the agreement. Deliver by 15 Dec" · date (today, "Yesterday" chip) · method chips · note · slip (camera) · [Save] and primary **[Save & share confirmation]** · inline errors (> 0, ≤ remaining, not future) · duplicate warning.
- **Payment recorded sheet**: confirmation card preview + **Copy image** · **Share** · **PDF** · Done.
- **Delete payment**: "Delete $50 paid on 08-12-2026? Totals will be recalculated. This is kept in the activity log." [Delete].
- **Blank template**: blank A4 preview · toggle "Include seller & delivery days" (off) · Copy image · PDF · Share.
- **Mark handed over**: date · note · ☑ "Create receipt now" (product = model, price = total, notes "Paid by installments, AGR-0007". You add the delivery fee in the usual receipt dialog). If the receipt page already has a draft: "Replace current receipt draft?"
- **Terminate**: reason (No payment or reply after reminder, clause 4 · Buyer withdrew, clause 3) · "Paid $350 is not refunded (clause 3/4)" · date · note · confirm tick. If not yet eligible: "Clause 4 isn't met yet. Terminate anyway?"
- **Refund (clause 5)**: amount (defaults to total paid) · date · method · note.
- **Conflict (409)**: "This agreement was changed by Dara 2 minutes ago." [Reload] (your unsaved input is kept for reference).

### 5.6 Receipts page changes (minimal, additive)

- Same layout and flow. Global buttons move to the app shell.
- **History panel**: server-backed list with **search** and **Load more** (no 50 cap) · new row actions **Download PDF again** and **Copy image** · Delete only for the owner (goes to Trash, Undo in the toast).
- Summary shows the next receipt number (preview). The final number is confirmed when you click **Create PDF**.
- "1 receipt waiting to sync" chip when a receipt was created offline.

### 5.7 Settings

- **Shop info** (the current dialog, now API-backed): name, address, phone, logo · **receipt number prefix** · **agreement prefix** · **default delivery days**. Staff see it read-only.
- **Team** (owner): add staff (name, username, temporary password), role, deactivate, reset password.
- **Trash** (owner): deleted agreements and receipts · Restore · Delete forever (typed confirmation).
- **Data**: *Import from this browser* (see §6) · *Export* (owner).

### 5.8 States, feedback, accessibility

- Every list has **loading skeletons, an empty state, an error state with Retry**, and an offline banner.
- Toasts for success. **Undo** for soft deletes. Confirm dialogs only for destructive or irreversible actions.
- Status always shown as **text + colour**, never colour alone. Colours differ in lightness too: Draft = grey, Active = amber, Paid = green, Handed over = green ✓, Attention = orange, Terminated = rose, Refunded = blue-slate, Cancelled = grey strikethrough.
- Dialogs trap focus and close on Esc. Icon buttons have `aria-label`. Touch targets ≥ 44 px. Keyboard: `N` new agreement · `P` record payment · `/` search · `Ctrl+Shift+Enter` keeps adding products on Receipts.
- **i18n**: all UI strings under `agreements.*`, `payments.*`, `auth.*`, `settings.*` in `en.json` and `km.json`. The **documents** (agreement, confirmation, reminder) are fixed Khmer text, independent of UI language.

---

## 6. Non-breaking guarantees

1. **Feature flag**: `VITE_API_ENABLED=false` (default until the API is live) → Receipts, history, shop info, dark mode, language, paper sizes, both templates, copy image and PDF behave exactly as today. Agreements are hidden.
2. **Receipt flow unchanged** for the user: same steps, same PDFs. The standard and elderly capture CSS are untouched (registry default).
3. **Public interfaces preserved**: `useReceiptHistory()` (`history`, `addEntry`, `getEntry`, `deleteEntry`, `getUniqueProductNames`) and `useBusinessInfoStore()` (state + `effectiveLogoUrl`) keep their names and shapes.
4. **Legacy data is never auto-deleted**. Import is idempotent (`legacy_client_id`), so running it twice is safe. A local copy stays as rollback.
5. **Receipt numbers**: the first receipt of each day prints exactly as today. Only the 2nd and later of a day get `-2`, `-3`.
6. **Login** is new when the API is on (a consequence of moving receipts to the server). Mitigations: 30-day "remember me" session, offline receipt outbox, PDF still generated in the browser.
7. **Old localStorage keys** stay as they are. New keys are namespaced (`receipt-pdf-creation-*`) and versioned.

**Legacy import flow**: after the first login on a browser that has local data, a banner reads "We found 23 receipts and your shop info in this browser. Import them to your account?" [Import] [Later]. Import parses old strings (`"Dec 08, 2026"`, quantities, prices) into dates and cents and uploads the logo data URL as a file. Shop info is imported only by the owner and only if the server's is empty. The result is shown ("23 imported, 0 skipped").

**Offline receipts**: PDF and copy image still work offline. The history entry goes to a local **outbox** and syncs automatically. Offline receipts keep the number already printed on the PDF (`origin=offline`).

---

## 7. Gaps found beyond the brief (and the fix)

| # | Gap | Fix in plan |
|---|---|---|
| 1 | Clause 1 promises a confirmation with total paid and remaining **after every payment** | Payment confirmation card + **Save & share confirmation** button + statement (§3.6) |
| 2 | Clause 2 delivery deadline wasn't tracked | `delivery_due_on`, countdown, overdue flag, **Mark handed over** (§3.3, §5.4) |
| 3 | Clause 3 (buyer quits) had no outcome | Terminate with reason **Buyer withdrew**; payments kept |
| 4 | Clause 4 needs a reminder, a 7-day window and "or reply" | Reminder panel, copyable Khmer message, **Buyer replied** action, eligibility flags (§3.7) |
| 5 | Clause 5 refund | **Refund** transition with amount and date. *Model swap* is planned for Phase 6. |
| 6 | Total price excludes delivery fee, but where is the fee charged? | **Create receipt** at hand-over carries the fee through the existing receipt dialog |
| 7 | Template wording can change later (it already did) | **Versioned templates**; agreements store `template_version` |
| 8 | Seller info could change later and rewrite old agreements | Seller name and phone **snapshotted** per agreement |
| 9 | Two staff editing or paying at once | Row locks for payments, `lock_version` + 409 dialog for edits |
| 10 | Double-tap / flaky network double payments | Client-generated idempotent payment IDs + duplicate warning |
| 11 | Overpayment | Blocked with a "Pay remaining" chip |
| 12 | Float money errors | Integer cents in the API and new UI |
| 13 | Payment proof | Optional **slip photo**, private storage |
| 14 | Accountability with staff | Activity log on every change, "recorded by" on payments |
| 15 | Accidental deletes | Soft delete, Trash, Undo toast, owner-only |
| 16 | `_initPersistence()` only runs on the Receipts page | Moved to bootstrap |
| 17 | Receipt numbers repeat daily | Server-side `-2`, `-3` suffix |
| 18 | Copy image fails on Firefox/Safari | Clipboard → Share → Download fallback |
| 19 | Khmer font not awaited before capture | `document.fonts.ready` |
| 20 | History capped at 50 entries, no re-download | Server history with search, pagination, re-download |
| 21 | Tailwind would scan `api/` | Exclude it from sources |
| 22 | No data portability or backup | Nightly DB backup + owner export |
| 23 | No tests | Vitest + Pest + regression checklist (§9) |

---

## 8. Phases and milestones

| Phase | Content | Milestone (definition of done) |
|---|---|---|
| **0. Foundations** (no visible change) | vue-router (hash) + AppShell · move `_initPersistence` to bootstrap · new UI primitives · Tailwind excludes `api/` · Vitest · repository adapters (local = today) · `usePdfGenerator` registry, font wait, copy fallback | App looks and behaves identically. Receipt PDFs pixel-identical to before. |
| **1. API skeleton + auth** | Laravel 12 in `api/`, PostgreSQL, Sanctum, users/roles, `app:create-owner`, shop settings + logo, Vite proxy, Pest, CI · Login page, session store, guards, axios + TanStack Query, `VITE_API_ENABLED` | Owner and staff can log in. Shop info syncs across two browsers. |
| **2. Receipts on the API** | receipts + items + counters, suffix numbering, endpoints, legacy import, outbox · history panel search, pagination, re-download | Receipt flow unchanged. History on the server. Import idempotent. |
| **3. Agreements core** | schema, state rules, CRUD, templates v1, document rendering (filled / partial / blank), editor with live preview, list, detail, blank template dialog, copy/PDF/share | Create → share blank or partial → fill → approve (no payment). PDF and image correct in Khmer. |
| **4. Payments** | payments CRUD, slip upload, balance derivation, auto Paid, approve + first payment, confirmation card, statement, success sheet, optimistic UI | Record, edit and delete payments. Totals always correct. Confirmation copied after every payment. |
| **5. Lifecycle & dashboard** | attention flags, reminders, buyer replied, terminate/refund/cancel/reopen, hand-over + **Create receipt** prefill, delivery countdown, KPIs, activity timeline, Trash, export | All clause outcomes possible. Dashboard numbers match the data. |
| **6. Later** | Buyer read-only link (`#/s/:token`, revocable) · model swap (clause 5) · in-app template editor (new versions) · customer directory · KHR payments · reports/CSV · Telegram notifications | Separate plan when we get there |

---

## 9. Testing and verification

**Automated: API (Pest)**
- Auth: login, rate limit, deactivated user, CSRF.
- **Policy matrix**: every endpoint × owner/staff/guest.
- **State machine**: every allowed and forbidden transition (e.g. revert with payments → 422; refund after hand-over → 422).
- Payments: overpayment blocked · **two concurrent payments that together overpay → exactly one succeeds** · idempotent retry · edit reopens Paid → Active · blocked after hand-over · soft delete + activity entry.
- Numbering: concurrent agreement creates get unique sequential numbers · receipts `-2`, `-3` under concurrency.
- Inactivity math: calendar edge cases (30 Nov + 3 months = 28 Feb; leap year) in Asia/Phnom_Penh.
- Import: the same batch twice → no duplicates. Old string formats parsed.

**Automated: frontend (Vitest)**
- Cents helpers, Khmer digits, template rendering (filled / partial / blank, title follows model), status helpers, adapter mapping (API snake_case ↔ existing camelCase history shape), payment form validation.

**Manual regression checklist (existing features, flag off and on)**
- Standard and elderly PDF on A4/A5/A6/custom: compare before/after screenshots (must match).
- Copy image · history duplicate · business logo upload · dark mode · km/en switch · draft autosave after reload · `Ctrl+Shift+Enter` · Esc closes dialogs.

**Manual end-to-end scenarios**
1. Blank template → copy image → buyer reviews → create draft → fill → approve with first payment → confirmation copied.
2. Several payments (incl. back-dated, edited, deleted) → balance and "#N" correct → final payment → Paid, deadline shown → mark handed over → Create receipt with delivery fee.
3. Inactivity: set the last payment 3+ months ago → reminder due → copy message → mark sent → wait 7 days (time travel in tests) → terminate.
4. Refund under clause 5. Cancel a draft. Reopen.
5. Staff account: cannot see Delete, Trash, Team, or Shop edit. API returns 403 if forced.
6. Two browsers editing the same draft → 409 dialog. Two staff paying at once → no overpayment.
7. Offline: receipt PDF works and syncs later. Agreements read-only with banner.
8. **Khmer rendering** in image and PDF (subscripts such as ្ត ្ដ ្រ) on Chrome desktop, Android Chrome and iOS Safari. Clipboard/share on each.

---

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| html2canvas mis-shapes Khmer (letter-spacing, uppercase transforms, font not loaded) | No letter-spacing or transforms on Khmer, font wait, device test matrix. Fallback: server-side Chromium rendering (Browsershot) in a later phase if needed. |
| A4 agreement overflows to a 2nd page and cuts a line | Layout tuned to one A4 page. Overflow check before export, with spacing reduced if needed. |
| iOS clipboard loses the click gesture after an async save | Promise-based `ClipboardItem` created inside the click, with Share/Download fallback |
| Login now required for receipts | 30-day session, offline outbox, flag allows a staged rollout |
| Cookie auth breaks if SPA and API sit on different domains | Same-origin deployment (assumed). Otherwise switch to token mode (open item). |
| Staff edit or delete payments wrongly | Full activity log with before/after. Owner reviews in the Activity tab. |
| Legacy browser data lost during migration | Never auto-deleted, idempotent import, local copy kept |

---

## 11. Open items: resolved

All six were confirmed on 2026-12-08 with the proposed answers, and are now decisions 14–19 in §1:

| Item | Resolution |
|---|---|
| Hosting | One domain (decision 14). If this changes, see the cookie risk in §10: switch Sanctum to token mode. |
| Khmer wording | Accepted as drafted (decision 15). Worth a final read by a native speaker during Phase 3 device testing. |
| Delivery days | 1–365, default 7 (decision 16) |
| Agreement number | Assigned at draft creation (decision 17) |
| Riel payments | Note only (decision 18) |
| Imported receipts | Attributed to the importing user (decision 19) |

## 12. Progress

### Phase 0: done (2026-12-08)

| Item | Where |
|---|---|
| Hash router, unknown paths redirect to `/` | `src/router/index.js` |
| App shell (renders only the page for now; the nav arrives with Agreements) | `src/layouts/AppShell.vue`, `src/App.vue` |
| Store persistence started once at app start-up, not inside ReceiptPage | `src/stores/persistence.js`, `src/main.js` |
| Local adapters for receipt history and shop info (same keys, same data shape) | `src/api/adapters/*Local.js` |
| `usePdfGenerator`: capture-CSS registry, font wait, optional fit-to-content page, copy fallback (clipboard → share → download) | `src/composables/usePdfGenerator.js` |
| Copy toast now says copied / shared / downloaded | `ReceiptPage.vue`, `en.json`, `km.json` |
| UI primitives: Dialog (with bottom-sheet mode), ConfirmDialog, Tabs, Badge, Progress, Skeleton, EmptyState, MoneyInput, Textarea, ChipGroup, FileDrop, Toast action | `src/components/ui/` |
| Cents helpers | `src/lib/money.js` |
| Tailwind ignores `api/` | `src/style.css` |
| Vitest (93 tests) | `tests/`, `vitest.config.js`, `npm test` |

**Differences from the plan text**
- The bottom "Sheet" is a mode of Dialog (`sheetOnMobile`), not a separate component. "Segmented/Chip group" is `ChipGroup`.
- `VITE_API_ENABLED` is left to Phase 1, where it first switches something.
- The file picker doesn't force the camera, because most transfer slips are screenshots from a banking app.

**Verified**
- Headless Edge, original build vs Phase 0 build, same seeded receipt. These matched pixel for pixel:
  - the home, delivery-dialog and dark-mode screenshots
  - the copied receipt image
- The PDF was identical apart from its timestamp.
- Esc, history, shop info and dark mode behaved the same after a reload.
- The URL changes from `/` to `/#/`.
- With the image clipboard and sharing disabled (as in older Firefox), the old build showed "Copy failed". The new build saves the PNG and says so.
- `npm audit` lists the same 12 advisories before and after: they're in vue, vue-i18n, jspdf and vite, already present, and none come from the new packages.

### Phase 1: done (2026-12-08)

**API (`api/`, Laravel 12.75, PHP 8.3, PostgreSQL)**

| Item | Where |
|---|---|
| Users: username, `owner`/`staff` role, active flag, last sign-in. No email and no public sign-up | `database/migrations/…create_users_table.php`, `app/Models/User.php` |
| Shop settings, a single row: name, address, phone, logo, receipt/agreement prefixes, default delivery days | `…create_shop_settings_table.php`, `app/Models/ShopSetting.php` |
| Sanctum SPA cookie auth. Login rate-limited to 5/min. 30-day "remember me" | `bootstrap/app.php`, `config/auth.php`, `AuthController` |
| Owner-only permissions as Gates, sent to the app by `GET /me` | `app/Enums/Permission.php`, `Role.php`, `AppServiceProvider` |
| Deactivated accounts are refused on their next request, with the reason | `app/Http/Middleware/EnsureUserIsActive.php` |
| Shop endpoints and logo upload. The logo is served publicly at `/api/v1/shop/logo?v=…` | `ShopController` |
| Team endpoints: list, add, rename, change role, deactivate, reset password. The owner can't lock themselves out | `UserController`, `Requests/Users/*` |
| Changing your password signs out your other devices. An owner reset signs that account out everywhere | `MeController`, `User::signOutEverywhere()` |
| `php artisan app:create-owner` | `app/Console/Commands/CreateOwner.php` |
| Errors and validation messages in Khmer when the app is in Khmer | `SetLocaleFromRequest`, `lang/km/*` |
| Pest: 55 tests on a real PostgreSQL test database. Pint clean | `tests/Feature/*` |

**App**

| Item | Where |
|---|---|
| `VITE_API_ENABLED` switch (off by default) | `src/config.js`, `.env.example` |
| HTTP client: CSRF cookie, 419 retry, 401 sends you to sign-in, 403 shows a toast, sends the app language | `src/api/http.js`, `handlers.js`, `errors.js`, `endpoints.js` |
| Session store, with an offline fallback to the last signed-in user | `src/stores/sessionStore.js` |
| Route guards: sign-in required, owner-only screens, safe redirect back after sign-in | `src/router/index.js`, `redirect.js` |
| Sign-in page | `src/features/auth/LoginPage.vue` |
| Top bar (Receipts · Team) and account menu (change password, Team, sign out) | `src/layouts/ApiChrome.vue`, `AppTopBar.vue`, `UserMenu.vue` |
| Team screen: add staff with a generated temporary password, edit, reset password, deactivate/reactivate with confirmation | `src/features/team/*` |
| Shop info from the API. It syncs on sign-in and whenever the tab comes back into view | `src/api/adapters/businessInfoApi.js`, `useShopSync.js` |
| The receipt page's shop dialog saves to the server, and staff see it read-only | `BusinessInfoDialog.vue` |
| Vitest: 152 tests | `tests/unit/*` |
| CI: frontend tests, both builds, and Pint + Pest on PostgreSQL | `.github/workflows/ci.yml` |

**Differences from the plan text**
- **TanStack Query is deferred to Phase 3.** It clashes with this project's packages through an optional Vue 2 peer dependency, and Phase 1 has only one list. Bumping Vue's patch version, which also clears an `npm audit` advisory, should resolve it when the agreement lists need caching.
- **No separate `#/settings/shop` page yet.** The existing shop dialog edits name, address, phone and logo through the API. The prefixes and default delivery days are in the API already, and their settings page comes in Phase 3, when they're first used.
- **The activity log (spatie) moves to Phase 3,** where agreements and payments need auditing.
- **The dev API runs on port 8010** (`SERVER_PORT`), because 8000–8003 are taken by other local projects.
- **Deactivating doesn't wipe sessions.** The next request is refused with the reason, which tells the person more than a bare sign-out.
- **Toasts sit below the top bar in API mode and are click-through,** so they never cover buttons.
- **Browser-only builds don't download the API code.** axios, the sign-in screen, the team screen and the top bar load only in API mode, so the main bundle is about 4 KB gzipped larger than Phase 0.

**Verified**
- Pest 55/55 and Vitest 152/152.
- End-to-end in headless Edge, with the owner and staff in two browsers: 29/29 checks passed with no console errors. They covered:
  - signing in, and a wrong password
  - shop name and logo saved on the server
  - the old browser key left untouched
  - adding staff
  - staff signing in, read-only shop info, Team blocked in the app and by the API (403)
  - a receipt PDF created in API mode
  - a shop rename reaching the other browser without a reload
  - deactivation: the staff member was signed out and told why, and couldn't sign in again
  - server errors in Khmer
  - a password change, signing out, and signing back in with the new password
  - the team screen at phone width
- Browser-only mode, rechecked against the original app:
  - screenshots and the copied image matched pixel for pixel
  - the PDF was identical apart from its timestamp
- Dev database left migrated and empty. Run `php artisan app:create-owner` to create your account.

### Phase 2: done (2026-12-08)

**API**

| Item | Where |
|---|---|
| `receipts`, `receipt_items`, `number_counters` tables. Money in cents with CHECK constraints. Soft deletes. pg_trgm search index on number, customer and phone | `database/migrations/2026_12_08_0900*` |
| Numbering: the first receipt of the day is `ChiOuy-20261208`, then `-2`, `-3`. An atomic `INSERT … ON CONFLICT … RETURNING` per day in the shop's timezone. The prefix comes from shop settings. A preview doesn't use a number up | `app/Support/ReceiptNumbers.php` |
| Create receipt: the app sends its own UUID, so a retry returns the receipt already saved. Offline receipts keep their printed `client_number` (origin `offline`) and don't use today's numbers. Totals recalculated with bcmath | `app/Actions/Receipts/CreateReceipt.php`, `app/Support/Money.php`, `ReceiptTotals.php` |
| List (newest first, cursor pages of 20, contains-search), show, delete and restore (owner), next number, product names | `ReceiptController` |
| Legacy import: entries as the browser stored them. Matched by browser id, so it's safe to repeat. One bad entry doesn't stop the batch. Keeps the number and creation time, credits the importing user, and doesn't use today's numbers | `app/Actions/Receipts/ImportLegacyReceipts.php`, `ImportController` |
| Pest: 106 tests, Pint clean | `tests/Feature/Api/ReceiptTest.php`, `ImportReceiptsTest.php`, `tests/Unit/MoneyTest.php` |

**App** (API mode only; browser-only mode unchanged)

| Item | Where |
|---|---|
| History from the server, with the same interface the receipt page already used | `src/composables/useReceiptHistory.js`, `useRemoteReceiptHistory.js` |
| Create PDF: save first, then print with the server's number. The summary shows the next number | `src/features/receipts/useServerReceiptFlow.js`, `useNextReceiptNumber.js` |
| Offline outbox: the PDF still works and the receipt is kept on this device. The next offline receipt steps to `-N+1`. Sync is automatic (sign-in, back online, tab visible) or via "Sync now". A refused receipt is kept and marked, never dropped | `src/api/receiptOutbox.js` |
| History panel: search (debounced), "Load more", made by, sync status, download PDF again, copy image, owner-only delete with Undo | `ReceiptHistoryPanel.vue` |
| Product name suggestions from all receipts on the server | `GET receipts/product-names` |
| Import banner ("We found 3 receipts and your shop info…"), plus "Import from this browser" in the account menu | `src/features/import/*` |
| Vitest: 192 tests | `tests/unit/*` |

**Differences from the plan text**
- **No `POST /import/shop` endpoint.** The banner copies shop info through the existing owner-only endpoints, and only when the server's shop info is empty.
- **Unit prices with more than 2 decimals** (e.g. `12.555`) are stored rounded to the cent. Only then can the saved total differ from the PDF, by at most a cent.
- **"Download PDF again" uses today's shop info and paper size,** which aren't stored per receipt.
- **Duplicate numbers can happen with offline receipts.** One made offline can share a number with one made online the same day. The plan allows this: `receipt_number` isn't unique.

**Verified**
- Pest 106/106 and Vitest 192/192.
- End-to-end in headless Edge, with the owner and staff in two browsers: 25/25 checks passed with no console errors. They covered:
  - importing 3 old receipts and shop info, and importing again (0 imported, 3 already there)
  - numbers `…-20261208` then `-2`, shown before Create PDF
  - history in order, with search and download PDF again
  - delete and Undo
  - staff: the shared next number (`-3`), no delete
  - offline: the PDF printed `-3`, the next number became `-4`, and the receipt synced by itself back online, marked offline and credited to staff
- Browser-only mode, rechecked against the original app:
  - home, dialog, history and dark-mode screenshots, and the copied image, matched pixel for pixel
  - the PDF was identical apart from its timestamp
- Dev database left migrated and empty.

**Known issue left as is (browser-only mode):** the old app builds today's receipt number from the UTC date. Between midnight and 7 am in Phnom Penh it shows yesterday's date. Fixing it would change browser-only behaviour, so it's left alone. API mode uses Phnom Penh time.

### Phase 3: done (2026-12-08)

**API**

| Item | Where |
|---|---|
| `agreements` table: every column from §4.4, including later-phase ones, with CHECK constraints and trigram search. `activity_log` with a string `subject_id` so it can point at UUID records. FK `receipts.agreement_id` | `database/migrations/2026_12_08_1000*`, `…1001*` |
| Numbering `AGR-0001`, from the shop's prefix, taken when the draft is created. A shared atomic counter (`Counters`), which receipt numbering now uses too | `app/Support/Counters.php`, `AgreementNumbers.php` |
| Rules: title follows model, phone normalised for search, required-to-approve fields, which fields are editable in each state | `app/Models/Agreement.php`, `app/Enums/AgreementStatus.php` |
| Create (the app sends its own id, so it's safe to retry), update with `lock_version` (409 + the current version), approve, revert to draft (0 payments), duplicate, delete/restore (owner) | `app/Actions/Agreements/*`, `AgreementController` |
| Activity log for created, updated (with before/after), corrected (after approval), approved, reverted, deleted, restored; `GET …/activity` | spatie/laravel-activitylog, `AgreementActivity` |
| Messages in English and Khmer | `lang/{en,km}/agreements.php` |
| Pest: 128 tests | `tests/Feature/Api/AgreementTest.php` |

**App**

| Item | Where |
|---|---|
| Template v1, word for word from the brief, versioned | `src/features/agreements/template/` |
| Document: header, exact text, dotted blanks, footer for blank, draft or approved. Khmer digits for days. A4 at 794 × 1122 px, so always one PDF page. One CSS source for screen and capture, which keeps the Kantumruy Pro font | `AgreementDocument.vue`, `documentCss.js` |
| List: tabs with counts, search (`/`), new (`N`), empty state, load more, a New button on phones | `AgreementsPage.vue` |
| Editor: form plus live preview with the focused blank highlighted; autosave (the draft is created on first input, the URL switches without losing focus); title follows model; price, day stepper and presets; completeness meter; locked fields after approval; conflict dialog; preview sheet on phones | `AgreementEditor*.vue`, `useAgreementEditor.js`, `AgreementForm.vue` |
| Approve dialog (summary, date, required "buyer agreed" tick, lock warning) | `ApproveAgreementDialog.vue` |
| Detail: actions for the current state, status stepper, Document and Activity tabs, details card, duplicate, back to draft, delete with Undo | `AgreementDetailPage.vue` |
| Blank template dialog ("include seller & delivery days" off by default) | `BlankTemplateDialog.vue` |
| Copy image, PDF and Share (Web Share with file, download fallback) | `DocumentShareActions.vue`, `usePdfGenerator.shareAsImage` |
| Shop settings page: shop info and logo, receipt and agreement prefixes with examples, default delivery days; read-only for staff | `src/features/settings/ShopSettingsPage.vue` |
| Agreements in the top bar; Shop settings in the account menu | `AppTopBar.vue`, `UserMenu.vue` |
| Vitest: 230 tests | `tests/unit/features/agreement*.test.js` and others |

**Differences from the plan text**
- **TanStack Query isn't used at all.** It conflicts with this project's packages through an optional Vue 2 peer dependency, which only `--legacy-peer-deps` would get past. A small Pinia store (`agreementsStore`) caches agreements by id and holds the filtered list.
- **The document is 1122 px tall, not 1123.** 1123 px is a fraction taller than A4 and spilled a sliver onto a second PDF page; the end-to-end check caught it.
- **Recording the first payment from the approve dialog comes with payments (Phase 4).**
- **Duplicate copies everything, including the buyer, into a new draft.**

**Bugs found and fixed while testing**
- A new draft returned `lock_version: null`.
- Searching an agreement number also matched phone numbers containing the same digits.
- Esc stopped working in a dialog after a focused button became disabled (e.g. while making a PDF). Dialogs now handle keys on the whole document.
- The document header fell back to a made-up shop name when none was set.

**Verified**
- Pest 128/128 and Vitest 230/230.
- End-to-end in headless Edge, with the owner and staff in two browsers: 40/40 checks passed with no console errors. They covered:
  - the blank template (empty, then seller and days only) and its PDF
  - `N` for a new agreement; the draft is created on first input, the URL switches and typing continues
  - live preview and highlight; completeness, then approve
  - the Khmer footer with the approval date
  - a one-page A4 PDF, and copy image at 1588 × 2244
  - the activity log, the locked model and a logged phone correction
  - back to draft and duplicate
  - staff: counts and search, no delete
  - a real two-person edit conflict resolved by reloading
  - delete and Undo
  - shop settings giving new agreements `CHI-0003` and 14 days, read-only for staff
  - the editor and list at phone width, and the list in Khmer
- Browser-only mode, rechecked against the original app:
  - home, dialog, history and dark-mode screenshots, and the copied image, matched pixel for pixel
  - the PDF was identical apart from its timestamp
- Dev database left migrated and empty.

### Phase 4: done (2026-12-09)

**API**

| Item | Where |
|---|---|
| `agreement_payments` table: app-made UUID, amount in cents (CHECK > 0), date, method (CHECK), other-method text, note, slip path, who created/edited, soft delete. Timestamps keep microseconds so same-day payments keep their order | `database/migrations/2026_12_09_090000_*` |
| Rules (§3.4): add while Active; edit/delete while Active or Paid, not after hand-over or once closed; the amount never takes the total above the price (editing counts the old amount); date not in the future | `app/Actions/Payments/PaymentRules.php`, `PaymentRequest` |
| Record (safe to retry by id; the agreement row is locked while writing), edit, delete (soft), restore (Undo, only if it still fits), all logged with before/after | `RecordPayment`, `ChangePayment` |
| Balance always derived: `total_paid`, `remaining`, `progress_pct`, `payment_count`, `last_payment_on`, `delivery_due_on` (one aggregate query on lists). Automatic **Paid in full** (dated by the last payment) and back to **Active** | `Agreement::withBalance()`, `SyncAgreementBalance` |
| "#N" and the balance after each payment, from date order | `app/Support/PaymentLedger.php`, `PaymentPayload` |
| Approve + first payment in one transaction (`first_payment` on `/approve`) | `ApproveAgreement` |
| Slip photo: private disk, served only to signed-in users, replaced/removed with the old file deleted | `PaymentController` |
| Back to draft is refused once there's a payment (`hasPayments()` is now real) | `RevertAgreementToDraft` |
| Messages in English and Khmer; a misplaced Khmer `accepted` message (it was nested under `between`) fixed | `lang/{en,km}/payments.php`, `validation.php` |
| Pest: 59 new tests (187 in total) | `tests/Feature/Api/PaymentTest.php` |

**App**

| Item | Where |
|---|---|
| Record / edit payment: big amount with $10–$100 chips that fit and "Remaining $X", live "after this payment" line and progress, "This completes the agreement · deliver by…", Today/Yesterday, method chips (Other → text), note (team only), slip photo shrunk to ≤ 1600 px JPEG in the browser (drops GPS data), warnings for a date before approval or a likely double entry, inline errors, "Save" and **"Save & share confirmation"** | `src/features/payments/RecordPaymentDialog.vue`, `PaymentFields.vue` |
| Payment confirmation card (clause 1), fixed Khmer, 480 px: this payment, "លើកទី N", total paid and remaining as of that payment, paid-in-full line with the delivery deadline. Copy image · PDF (one page, as tall as the card) · Share | `PaymentConfirmationCard.vue`, `PaymentConfirmationDialog.vue` |
| Statement: every payment with the running balance, A4 width, one-page PDF | `PaymentStatement.vue`, `StatementDialog.vue` |
| Payments tab (opens first once approved): table on wide screens, cards on phones; share confirmation · edit · delete per row; slip viewer | `PaymentsPanel.vue`, `SlipViewerDialog.vue` |
| Balance card; "Paid in full on … · deliver by … (n days left / overdue)" banner with "Share paid-in-full confirmation"; `P` shortcut and a floating Record payment button on phones | `AgreementBalanceCard.vue`, `AgreementDetailPage.vue` |
| Approve dialog: "Record the first payment now" (on by default, clause 6), then the confirmation opens | `ApproveAgreementDialog.vue` |
| List: progress "$350 of $1,000 · $650 left", last paid, inline **+ Payment** on active rows | `AgreementListRow.vue`, `AgreementsPage.vue` |
| Activity timeline for payments (amounts, dates, before → after), paid in full, reopened, slips | `AgreementActivityList.vue` |
| Payments store: every reply carries the list and the agreement's totals; delete is instant with rollback | `src/stores/paymentsStore.js` |
| Vitest: 35 new tests (265 in total) | `tests/unit/features/payment*.test.js`, `tests/unit/lib/time.test.js` |

**Differences from the plan text**
- **Recording and editing wait for the server; deleting is instant.** The confirmation goes to the buyer, so it must show confirmed totals rather than a guess that could roll back. Client-side checks make the form feel instant, and the request is short. Delete updates the list and totals at once and rolls back on error.
- **Payment notes and slips are never printed** on the confirmation or statement. Notes like "paid by sister" are for the team.
- **The slip is sent with the payment**, or added or replaced afterwards (`POST payments/{id}/slip`). PHP can't read files from a `PUT`.

**Bugs found and fixed while testing**
- A dialog mounted already open (rather than opened later) started without its payment id and an empty form. Dialogs now set themselves up on mount too.
- "Last paid 10 hours ago" for a payment made today. Dates without a time now read "today", "yesterday", "3 days ago".
- Two payments recorded in the same second could swap numbers, because timestamps were stored to the second. Fixed by storing microseconds.
- List columns didn't line up when only some rows had "+ Payment". Paid rows showed "$0.00 left"; they now show the price and "All $X paid".

**Verified**
- Pest 187/187, Pint clean, Vitest 265/265.
- End-to-end in headless Edge: 43/43 checks with no console errors. The owner and staff used two browsers on two separate PHP servers, so their requests really ran in parallel. Covered:
  - approve with first payment and slip, then the confirmation: Khmer text, a 960 px copied image, and a one-page 127 mm PDF
  - the slip served to the team, and 401 when signed out
  - `P`; a back-dated payment renumbering the rest, with the before-approval warning
  - overpayment blocked; paying the rest gives Paid in full with the delivery banner and no Record button
  - the statement and its one-page PDF
  - an edit reopening the balance; delete with Undo
  - the activity log; no "Back to draft" once paid
  - staff paying from the list row
  - two people paying at once: exactly one succeeds. A double-sent payment is recorded once.
  - the phone layout as cards with a bottom sheet; Khmer
- Browser-only mode rechecked against the original app: home, dialog, history and dark screenshots and the copied image are identical; the PDF is identical apart from timestamps.

### Phase 5: done (2026-12-09)

**API**

| Item | Where |
|---|---|
| Clause outcomes as explicit commands: reminder sent (only once due), buyer replied, terminate (clause 3/4, payments kept, logs whether clause 4 was met), refund (clause 5, ≤ paid, not after hand-over, method kept), cancel (draft or unpaid), reopen (reason required; back to Draft, Active or Paid from the payments; pending reminder cleared), hand-over and undo. Each locks the row, bumps `lock_version` and is logged | `app/Actions/Agreements/ChangeAgreementState.php`, `AgreementLifecycleController` |
| Needs attention (§3.3): reminder due (3 calendar months, Phnom Penh), waiting for a reply (7 days), can terminate, delivery due ≤ 2 days, delivery overdue. In PHP for one agreement, in SQL for filters and counts, with a test that runs both against the same agreements on several days | `app/Support/AgreementLifecycle.php` |
| List: `attention` filter, sort by recent activity, most left to pay or longest without payment (numbered pages for the computed sorts) | `AgreementController::index` |
| Dashboard figures: still to collect (active only), payments received this month, attention counts per kind | `AgreementController::summary` |
| Hand-over receipt linked to its agreement (`agreement_id` on `POST receipts`; the first one is kept) | `CreateReceipt`, `StoreReceiptRequest` |
| Trash (owner): list, delete forever (with payments and slip photos) | `TrashController` |
| Export (owner): everything as JSON, agreements and payments as CSV (UTF-8 BOM for Khmer in Excel, formula-safe cells), streamed | `ExportController` |
| `refund_method` column (additive) | `database/migrations/2026_12_09_130000_*` |
| Pest: 46 new tests (233 in total) | `tests/Feature/Api/LifecycleTest.php` |

**App**

| Item | Where |
|---|---|
| One "what's next" panel on the agreement: clause 4 steps (copy the Khmer reminder §3.7 · mark sent · n days left · buyer replied · terminate), delivery countdown with Mark handed over, handed over with its receipt, or how it was closed (reason, refund, note) with Reopen | `src/features/agreements/lifecycle/LifecyclePanel.vue`, `reminderMessage.js` |
| Dialogs for every outcome: reminder date, reply note, terminate (reason chips, clause 4 warning, "not refunded" tick), refund (defaults to total paid), cancel, reopen (says where it goes back to), hand-over (+ create receipt, warns before replacing a receipt draft), undo | `lifecycle/LifecycleDialogs.vue` |
| Main button follows the state: Approve → Record payment → Mark handed over → Create receipt → Reopen; the rest in the ⋯ menu | `AgreementDetailPage.vue` |
| Create receipt: fills the receipt page (product = model, price = total, buyer, note with the agreement number) and links the receipt when it's saved; you add the delivery fee there | `lifecycle/receiptPrefill.js`, `src/lib/agreementLink.js`, `useRemoteReceiptHistory.js` |
| Dashboard on the list: still to collect, received this month, active, needs attention (filters); chips per kind of attention; sort; attention badges on rows ("Reminder due", "Reply by …", "Deliver by …"); "Handed over" badge | `AgreementsDashboard.vue`, `AgreementsPage.vue`, `AgreementListRow.vue`, `AgreementStatusBadge.vue` |
| Trash page (typed confirmation for delete forever) and Export page; both in the account menu for the owner | `src/features/settings/TrashPage.vue`, `DataPage.vue`, `UserMenu.vue` |
| Activity timeline for every outcome, with notes and reasons quoted | `AgreementActivityList.vue` |
| Vitest: 17 new tests (282 in total) | `tests/unit/features/lifecycle.test.js` and others |

**Differences from the plan text**
- **A reminder can only be marked sent once it's due.** Otherwise a reminder sent too early would make "can terminate" appear before clause 4 allows it.
- **Reopening clears a pending reminder.** A reopened agreement isn't immediately "can terminate" again; the activity log keeps the old dates.
- **"Received this month" counts payments dated this month**, including ones later refunded; the card says so. Refunds show on the agreement itself.
- **The Data page is export only.** "Import from this browser" stays where it was (account menu and banner, Phase 2).

**Bugs found and fixed while testing**
- Page 2 of the sorted list skipped rows (wrong offset).
- "Most left to pay" ranked drafts as if they owed their full price.
- On phones, list rows showed the amount before the agreement number. Grid items with only a row set are placed first; this had been there since Phase 3.
- "1 days" in the details card and approve dialog.
- Relative times showed English ("today", "this minute") in the Khmer interface, because Edge and Chrome on Windows have no Khmer data for them. Khmer words are now used as a fallback.

**Verified**
- Pest 233/233, Pint clean, Vitest 282/282, `composer audit` clean.
- End-to-end in headless Edge, owner and staff: 42/42 checks with no console errors. Covered:
  - dashboard figures, chips and filters, row badges, sort
  - copying the Khmer reminder, then marking it sent ("7 days left")
  - buyer replied restarting the clock
  - terminate (with the clause 4 warning and the tick), then reopen
  - cancel a draft (and none once paid), refund with method
  - hand-over, then the receipt prefilled and created as a PDF and linked back to the agreement
  - Trash with typed delete forever, really gone
  - JSON and CSV export, the Export page; staff kept out of Trash and Export
  - phone layout and Khmer
- The Phase 4 end-to-end check rerun: 43/43.
- Browser-only mode rechecked against the original app: all screenshots and the copied image identical, the PDF identical apart from timestamps.

### Phase 6 plan (agreed 2026-12-09)

Chosen: **customer directory** (with buyer suggestions in the editor), **riel payments** (shop rate, editable per payment), **model swap** (clause 5), **buyer read-only link**, **agreement wording editor**. Not now: reports, Telegram alerts. Nothing is committed yet (your choice).

| Feature | Design |
|---|---|
| **Customers** | No new table: a customer is a phone number (digits only) seen on agreements or receipts, named by the latest name used. Receipts get a `phone_normalized` column (additive, backfilled). `GET /customers?search` (newest activity first), `GET /customers/{phone}` (agreements with balances, receipts, totals), `GET /customers/suggestions?q` (name + phone, for the editor). Pages: `#/customers`, `#/customers/:phone` with "New agreement for this buyer"; "Customers" in the top bar. Buyer name and phone in the editor suggest past buyers; picking one fills both (this was in the Phase 3 spec, §5.3, and is now built). |
| **Riel payments** | Shop setting `khr_rate` (default 4,100 ៛ = $1). A payment can be in riel: it stores `currency = KHR`, the riel amount and the rate used, and counts `amount_cents` = riel ÷ rate (rounded half up). The balance stays in dollars. Paying the rest in riel can't overshoot by rounding: the smallest riel amount that covers what remains counts as exactly the remaining. The form gets a $ / ៛ switch, riel chips and the rate (pre-filled, editable). The confirmation and statement show the riel amount and rate. |
| **Model swap (clause 5)** | `POST /agreements/{id}/swap` (Active or Paid, not handed over): new model, price (defaults to the old price), delivery days, the buyer's consent tick and a note. In one transaction: a new agreement is created already approved (same buyer and seller, latest wording); the money paid carries over as its first payment ("carried over from AGR-0007"); the old agreement closes with the new status **Swapped**, linked both ways. If the new price is below what was paid, the difference is recorded as refunded to the buyer (method chosen in the dialog). Swapped agreements can't be reopened. |
| **Buyer link** | Off by default. "Buyer link" on an approved agreement turns it on (a random 43-character token) or off (the token is deleted, so an old link never works again). Public `GET /api/v1/public/agreements/{token}` (no login, rate-limited, `no-store`, `noindex`) returns the shop, the terms, the balance and the payments: no notes, slips, staff names or internal note, and the buyer's phone partly hidden. Page `#/s/:token` with no app bar or login, Khmer first with an English switch: status, balance, payments, the agreement and "Save as PDF". |
| **Wording editor** | Version 1 stays the built-in text. Later versions are stored on the server (`agreement_templates`: version, content as JSON, note, who, when). The owner edits the headings and clauses in `#/settings/agreement-wording`, with a live A4 preview that blocks publishing if the text no longer fits one page. Exactly one clause holds the delivery-days blank. Publishing makes version N+1 for **new** agreements. Approved agreements never change. A draft keeps its version but offers "Use the latest wording". The app loads versions on demand and shows "Loading wording…" rather than the wrong text. The public link includes its agreement's wording. |

### Phase 6: done (2026-12-09)

**API**

| Item | Where |
|---|---|
| Customers from agreements and receipts by phone digits, with what they owe and have paid; detail with agreements and receipts; suggestions for the editor. Receipts get `phone_normalized` (additive, backfilled) | `CustomerController`, `database/migrations/2026_12_09_150000_*` |
| Riel payments: `currency`, `amount_khr`, `khr_rate` on payments, `khr_rate` in shop settings; dollar value rounded half up; paying the rest in riel can't overshoot | `app/Support/Riel.php`, `app/Actions/Payments/PaymentAmount.php`, `…160000_*` |
| Model swap: new status **swapped**, `swapped_from_id` / `swapped_to_id`; one transaction makes the new approved agreement, carries the money over, closes the old one (and records any difference refunded) | `SwapAgreementModel`, `…170000_*` |
| Buyer link: turn on/off (new random token each time), public read-only endpoint outside the session middleware, rate-limited, `no-store`, `noindex` | `ChangeAgreementState::enableShare/disableShare`, `PublicAgreementController` |
| Wording versions: `agreement_templates` (v2+), publish (owner) with structure checks (exactly one delivery-days clause), new agreements use the newest, drafts can switch | `AgreementTemplateController`, `AgreementTemplate`, `…180000_*` |
| Pest: 46 new tests (279 in total) | `CustomerTest`, `SwapTest`, `BuyerLinkAndWordingTest`, `PaymentTest` (riel) |

**App**

| Item | Where |
|---|---|
| Customers page (search, owes, last activity) and customer page (stats, agreements with "+ Payment", receipts, copy/call phone, "New agreement for this buyer"); "Customers" in the top bar; "View customer" on agreements | `src/features/customers/` |
| Buyer-name suggestions in the editor (keyboard and touch), filling the phone | `BuyerNameInput.vue` |
| Riel in the payment form ($ / ៛ switch, riel chips incl. "Remaining …៛", rate pre-filled from the shop, live "Counts as $X"), on the confirmation, statement, payments list and activity; rate in shop settings | `PaymentFields.vue`, `src/lib/riel.js` |
| Swap dialog (new model, price, days, buyer agreed, refund method when cheaper), Swapped badge and panel linking to the new agreement, "Swapped from" on the new one | `LifecycleDialogs.vue`, `LifecyclePanel.vue` |
| Buyer link dialog (on/off, copy, share, open) and the buyer's page `#/s/:token`: Khmer first with an English switch, balance, payments, the agreement and statement as image/PDF, fits a phone | `BuyerLinkDialog.vue`, `src/features/buyer/BuyerViewPage.vue` |
| Wording editor (owner): headings and clauses (add, move, remove; the delivery-days clause stays), live A4 preview, one-page check that blocks publishing, version history with Show / Start from this; drafts offered the newest wording | `src/features/settings/AgreementWordingPage.vue`, `template/index.js`, `AgreementEditor.vue` |
| Vitest: 17 new tests (299 in total) | `tests/unit/features/phase6.test.js` |

**Differences from the plan text**
- **The customer's name comes from their latest agreement, else their latest receipt.** "Latest record of any kind" let a short receipt name ("Sokha") replace the agreement's full name.
- **A riel amount within rounding of the remaining is accepted as exactly the remaining.** Only clearly larger amounts are refused, with the riel amount that would cover it.
- **Payment notes stay off the buyer page**, like the confirmation and statement.

**Bugs found and fixed while testing**
- Going straight from one agreement to another (e.g. the old one after a swap) showed the previous page's cached data; the detail page now reloads when the id changes.
- The buyer page answered 401 in a browser holding a stale login session, because the session check runs on every API route. It now runs outside the session middleware, so buyers get no cookies at all.
- The rate box in the riel form had no visible label.

**Verified**
- Pest 279/279, Pint clean, Vitest 299/299, `composer audit` clean.
- End-to-end, Phase 6: 31/31 checks with no console errors. Covered:
  - customers (one buyer across agreement and receipt), the customer page, a new agreement prefilled from it
  - buyer suggestions; a riel payment and its confirmation
  - swap: money carried over, old Swapped and linked
  - buyer link: opened as a signed-out phone, Khmer and English, private details hidden; turned off, it stops working
  - riel rate in shop settings
  - the wording editor: live preview, the one-page block, publishing v2, new agreements on v2, an older draft switching to v2
  - staff limits; Khmer and phone layouts
- Phase 4 (43/43) and Phase 5 (42/42) end-to-end checks rerun on the same build.
- Browser-only mode rechecked against the original app: screenshots and copied image identical, the PDF identical apart from timestamps.

### After Phase 6: fixes and several slips (2026-12-10)

**Riel always rounds down.** 40,000៛ at 4,100 now counts as $9.75, not $9.76, and dollars shown in riel round down too (`rielToCents`, `centsToRiel` in `src/lib/riel.js`; `Riel::toCents`, `Riel::fromCents`). Paying the "Remaining" riel amount still settles the balance in full: at rates such as 4,123, rounding down twice would otherwise leave a cent (`rielValueCents`, `PaymentAmount`).

**Confirmation image: text sat too low.** html2canvas measures font baselines in the live page with a 1×1 `<img>`, and Tailwind's preflight makes every `<img>` a block. All text in the image was drawn too low (7 px at 13 px), which showed in the "លើកទី ១" pill. Capture types registered with `fixTextBaseline` (agreement, confirmation, statement) keep that probe inline while they are captured. Receipt captures are unchanged.

**Several slip photos per payment (up to 5).**
- New `agreement_payment_slips` table, with `position` giving the order. The migration moves each existing `slip_path` into it, and its rollback restores the first slip.
- API:
  - `POST payments/{id}/slips` (`slips[]`), `GET` and `DELETE payments/{id}/slips/{slip}`. Deleting a slip that is already gone counts as done.
  - New payments accept `slips[]`.
  - The old `…/slip` routes keep working for open older app versions: first slip, replace all, remove all.
  - The resource adds `slips: [{id, url}]` and keeps `has_slip` and `slip_url`.
- App:
  - A thumbnail grid in the payment form (pick or drop several at once).
  - Edits remove photos before adding new ones, and a retry doesn't repeat finished steps.
  - The payments list shows the count, and the slip viewer has previous/next, arrow keys and thumbnails.
  - The activity log shows the count ("added 3 slip photos").
- Tests run in browser-only mode whatever `.env.local` says (`vitest.config.js`).

**Verified**
- Pest 283/283, Pint clean, Vitest 309/309.
- End-to-end on an isolated API with the test database: 9/9 checks. Covered:
  - three photos in one pick, stored in order
  - the viewer
  - editing: remove one, add four (five fit, one refused with a message)
  - the phone layout in dark mode
- The migration ran on the dev database (8 slips moved, files intact); rollback and re-run checked on the test database.

### Not built

Reports and Telegram alerts (your choice for Phase 6). Both can be added later on top of the existing data: the summary endpoint already has the figures a report would start from, and the attention rules are what a daily alert would send.
