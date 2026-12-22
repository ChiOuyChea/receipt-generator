# Receipt PDF Creator: API

The Laravel 12 API behind the app's optional **API mode** (see the root `README.md` for setup). The Vue app in the repository root talks to it on the same origin, using Sanctum's cookie session.

The full design is in `../plan-agreements-payments.md` (§4.3–4.6).

## What's here (Phases 1–6)

| Endpoint (`/api/v1`) | Who |
|---|---|
| `POST auth/login` · `POST auth/logout` | anyone / signed in. Login is rate-limited to 5 a minute |
| `GET me` · `PUT me/password` | signed in |
| `GET shop` | signed in |
| `PUT shop` · `POST shop/logo` · `DELETE shop/logo` | owner |
| `GET shop/logo` | public (shown on receipts) |
| `GET users` · `POST users` · `PATCH users/{id}` · `POST users/{id}/reset-password` | owner |
| `GET receipts?search&cursor` · `POST receipts` · `GET receipts/{id}` | signed in |
| `GET receipts/next-number` · `GET receipts/product-names` | signed in |
| `DELETE receipts/{id}` · `POST receipts/{id}/restore` | owner |
| `POST import/receipts` | signed in. Imports receipt history saved in a browser; safe to repeat |
| `GET agreements?status&attention&sort&search&cursor` · `GET agreements/summary` · `POST agreements` · `GET agreements/{id}` · `PUT agreements/{id}` | signed in |
| `POST agreements/{id}/approve` · `/revert-to-draft` · `/duplicate` · `GET agreements/{id}/activity` | signed in |
| `POST agreements/{id}/reminders` · `/buyer-replied` · `/terminate` · `/refund` · `/cancel` · `/reopen` · `POST`/`DELETE agreements/{id}/hand-over` | signed in |
| `DELETE agreements/{id}` · `POST agreements/{id}/restore` | owner |
| `POST agreements/{id}/swap` · `POST`/`DELETE agreements/{id}/share` · `POST agreements/{id}/upgrade-wording` | signed in |
| `GET customers?search&cursor` · `GET customers/{phone}` · `GET customers/suggestions?q` | signed in |
| `GET agreement-templates` | signed in |
| `POST agreement-templates` | owner |
| `GET public/agreements/{token}` | anyone with the buyer link (no session, rate-limited) |
| `GET trash` · `DELETE trash/agreements/{id}` · `DELETE trash/receipts/{id}` (delete forever, only from Trash) | owner |
| `GET export` (JSON) · `GET export/agreements.csv` · `GET export/payments.csv` | owner |
| `GET agreements/{id}/payments` · `POST agreements/{id}/payments` · `PUT payments/{id}` · `DELETE payments/{id}` · `POST payments/{id}/restore` | signed in |
| `GET payments/{id}/slip` · `POST payments/{id}/slip` · `DELETE payments/{id}/slip` | signed in (slips are never public) |

- **Agreements:**
  - Numbered `AGR-0001`, `AGR-0002`, … when the draft is created; the prefix is in shop settings.
  - Drafts can be incomplete. Approving requires every printed field (`Agreement::missingFields()`), and after approval only the phone numbers and the internal note can change.
  - `PUT` takes `lock_version` and answers 409 with the current version if someone else saved first.
  - Every change goes to the activity log (spatie/laravel-activitylog) with before/after values.
  - `POST …/approve` can carry `first_payment` (clause 6); approval and payment succeed or fail together.

- **Payments:**
  - Amount and date are required; the amount can never take the total above the fixed price, and the date can't be in the future. Method, note and a slip photo (jpg/png/webp ≤ 2 MB, private disk) are optional.
  - The app sends its own payment id, so a retried request records the payment once. The agreement row is locked while writing, so two people paying at once can't overpay.
  - Totals are never stored: `total_paid`, `remaining`, `payment_count` and `last_payment_on` come from the payments (one aggregate query on lists). The agreement becomes **Paid in full** when they reach the price, and back to **Active** if an edit or delete reopens the balance.
  - Payments can be added while Active, and edited or deleted while Active or Paid (not after hand-over or once closed). Deletes are soft, with restore as the Undo.
  - "Payment #N" and the balance after each payment are computed in date order (`app/Support/PaymentLedger.php`), so a back-dated payment renumbers the rest. Every change returns the payment, the agreement's new totals and the whole list.

- **Clause outcomes** (`app/Actions/Agreements/ChangeAgreementState.php`), each an explicit command with its own checks and activity entry:
  - *Reminder* (clause 4): allowed once 3 calendar months pass without a payment or reply (30 Nov → 28 Feb). The buyer then has 7 days; a payment or *buyer replied* after the reminder clears it.
  - *Terminate* (clause 3 or 4, payments kept), *refund* (clause 5, up to what was paid, not after hand-over), *cancel* (draft or unpaid), *reopen* (reason required; back to Draft, Active or Paid from the payments).
  - *Hand-over* ends the delivery countdown and locks payments; it can be undone.
- **Needs attention** (`app/Support/AgreementLifecycle.php`): reminder due, waiting for a reply, can terminate, delivery due within 2 days, delivery overdue. Computed in PHP for one agreement and as SQL for list filters and dashboard counts; a test keeps both in agreement. `GET agreements/summary` adds what's still to collect, payments received this month and these counts.
- **Hand-over receipt:** `POST receipts` takes an optional `agreement_id`; the first receipt made for an agreement is linked to it.
- **Trash and export:** "delete forever" also removes payments and slip photos. Exports leave out Trash, passwords and sessions; CSV cells that would run as spreadsheet formulas are prefixed with `'`.

- **Phase 6:**
  - *Customers* are phone numbers (digits only) seen on agreements or receipts, named from their latest agreement (else receipt). Receipts keep a digits-only `phone_normalized`.
  - *Riel payments*: `currency = KHR` with `amount_khr` and `khr_rate`; `amount_cents` is what counts (half-up). The smallest riel amount that covers what remains counts as exactly it (`app/Support/Riel.php`, `PaymentAmount`). The shop's default rate is `khr_rate` in shop settings.
  - *Model swap* (clause 5, `SwapAgreementModel`): a new approved agreement, the money paid carried over as its first payment, the old one closed as **swapped** (both linked); a cheaper new model records the difference as refunded.
  - *Buyer link*: a random 43-character token, deleted when turned off. The public endpoint shows terms, balance and payments only (no notes, slips, staff or internal note; phone partly hidden), with `no-store` and `noindex`.
  - *Wording versions*: version 1 is built into the app; the owner publishes 2, 3, … (`agreement_templates`). New agreements use the newest; drafts can switch; approved ones never change.

- **Receipt numbers:** the first receipt of a day is `ChiOuy-20261208`; later ones are `-2`, `-3` (`app/Support/ReceiptNumbers.php`). They come from an atomic counter per day in the shop's timezone, and the prefix is set in shop settings.
- **Creating receipts:** `POST receipts` takes an app-generated UUID, so a retried request returns the receipt already saved. A receipt made offline sends `client_number` (the number printed on its PDF), which is kept. Totals are recalculated in exact cents (`app/Support/Money.php`, `ReceiptTotals.php`).

- **Roles:** `owner` and `staff`. Owner-only abilities are listed in `app/Enums/Permission.php`. Each one is a Gate, and `GET /me` returns them so the app can hide what a user can't do.
- **Deactivation:** a deactivated account is refused on its very next request, with the reason (`EnsureUserIsActive`).
- **Password changes:** changing your own password signs out your other devices. An owner reset signs that account out everywhere.
- **Language:** messages follow the app's language (`Accept-Language: km` gives Khmer).

## Commands

```bash
php artisan migrate
php artisan app:create-owner   # first owner account, or a recovery account
php artisan serve              # 127.0.0.1:8010 (SERVER_PORT in .env)
vendor/bin/pest                # tests; they use the receipt_pdf_test PostgreSQL database
vendor/bin/pint                # code style
```
