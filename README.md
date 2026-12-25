# Receipt PDF Creator

A professional receipt builder and PDF export tool built with Vue 3. Manage products, confirm delivery details, preview receipt layouts, and export print-ready PDFs.

## Features

- **Product Management** — Add, edit, reorder, and remove products with real-time total calculations
- **Receipt Templates** — Standard and elderly-friendly (larger text) receipt layouts
- **Custom Paper Sizes** — A4, A5, A6, or custom dimensions (mm)
- **Business Info Customization** — Set your own shop name, address, phone number, and logo
- **PDF Export** — Generate multi-page PDFs at the selected paper size
- **Copy as Image** — Copy the receipt to clipboard as a PNG (falls back to the share sheet or a download where copying images isn't supported)
- **Order Histories** — Search and filter saved orders, open one to copy its receipt or download the PDF, change its status, duplicate or delete it
- **Self Pickup** — Orders collected at the shop need no delivery address
- **Draft Auto-Save** — Work-in-progress is persisted to localStorage
- **Dark Mode** — Toggle between light and dark themes
- **Bilingual** — English and Khmer (vue-i18n)

## Tech Stack

- **Vue 3** (Composition API, `<script setup>`)
- **Pinia** for state management
- **Vue Router** (hash history)
- **Vite** for build tooling
- **Vitest** + **Vue Test Utils** for tests
- **TailwindCSS** for styling
- **jsPDF** + **html2canvas** for PDF/image generation
- **vue-i18n** for internationalization
- **axios** for the optional API (loaded only in API mode)
- Optional backend in `api/`: **Laravel 12**, PHP 8.3, MariaDB, Sanctum, Pest

## Getting Started

```bash
npm install
npm run dev
```

By default the app runs entirely in the browser, as it always has: no sign-in, and everything is saved in this browser.

## API mode (optional)

API mode moves shop info and receipt history to a server shared by every device. The owner and staff sign in, and only the owner can edit shop info, delete records or manage the team. It also adds **installment agreements**:
- the Khmer terms, filled in per buyer
- a blank template to share before taking the buyer's details
- a live A4 preview, and approval
- copy image, PDF and share

Payments come next; see `plan-agreements-payments.md`.

Requirements: PHP 8.3, Composer and MariaDB 10.6 or newer (11.8 recommended; MySQL won't do).

```bash
# 1. API (once)
cd api
composer install
cp .env.example .env
php artisan key:generate
# set DB_PORT, DB_USERNAME and DB_PASSWORD in .env, then:
mariadb -u root -p -e "create database receipt_pdf"
mariadb -u root -p -e "create database receipt_pdf_test"   # used by the API tests
php artisan migrate
php artisan app:create-owner              # the first account; there is no public sign-up

# 2. Run the API (listens on 127.0.0.1:8010, set by SERVER_PORT in api/.env)
php artisan serve

# 3. Run the app with the API switched on (in the repo root, in another terminal)
#    First create .env.local containing the line VITE_API_ENABLED=true (see .env.example).
npm run dev                               # forwards /api and /sanctum to the API
```

Sign in with the owner account, then add staff from **Team** in the account menu.

**Deploying:** serve the built app (`dist/`) and the API from the **same domain**. For example, nginx sends `/api` and `/sanctum` to Laravel's `api/public/index.php` and everything else to `dist/`. In `api/.env`:
- set `APP_URL` to the site's address
- set `SANCTUM_STATEFUL_DOMAINS` to the site's host
- set `SESSION_SECURE_COOKIE=true` when using HTTPS

Build the app with `VITE_API_ENABLED=true`.

**Moving from the old PostgreSQL database (once):** set `PG_DATABASE`, `PG_USERNAME` and `PG_PASSWORD` in `api/.env`, then run `php artisan migrate` and `php artisan app:copy-from-postgres`. It only reads PostgreSQL, refuses a MariaDB database that already has records, and compares every value afterwards. Then copy `api/storage/app/private` (photos, slips and the logo).

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start development server |
| `npm run build` | Build for production |
| `npm run preview` | Preview production build |
| `npm test` | Run the unit tests once |
| `npm run test:watch` | Run the unit tests in watch mode |
| `cd api && vendor/bin/pest` | Run the API tests (uses the `receipt_pdf_test` database) |
| `cd api && vendor/bin/pint` | Format the PHP code |
| `cd api && php artisan app:create-owner` | Create an owner account (first setup, or recovery) |
