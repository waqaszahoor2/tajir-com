# SMART TAJIR — React + TypeScript

Privacy-Preserved Retail Management System, converted from the single-file
HTML prototype
[`FYP-polished-v18.html`](../your_files/smart-tajir-polished/FYP-polished-v18.html)
(5,171 lines — the single source of truth for the design; never edited by
this project).

## Stack

Vite 6 + React 19 + TypeScript 5.8, `react-router-dom` 7 (BrowserRouter, SPA
fallback via `vercel.json`), `lucide-react` for icons. Animations are CSS
only, as in the original — no animation library.

## Install / run / build

```bash
npm install
npm run dev      # local dev; /api is proxied to http://127.0.0.1:8000
npm run build    # tsc + vite build -> dist/
npm run preview  # serve the production build locally
```

## Deploy (Vercel)

Import this folder as a Vite project (or drag the folder into the Vercel
dashboard). `vercel.json` sets the framework, build command, `dist` output
and the SPA rewrite (`/(.*)` → `/index.html`). No dashboard config needed.

## Backend API — real vs demo

The API layer is `src/services/api.ts`. Base URL is `VITE_API_BASE_URL`
(see `.env.example`); empty means same-origin (`/api/v1` on the serving
host). Requests use `credentials: 'include'` and send the `X-CSRF-Token`
header (read from the readable CSRF cookie) on non-GET requests, like the
real client. Only real `/api/v1` endpoints are used — none are invented:

`/auth/login`, `/auth/logout`, `/auth/me`, `/auth/setup-owner`,
`/catalog/products`, `/catalog/categories`, `/inventory/balances`,
`/pos/sales`, `/customers`, `/expenses`, `/reports/sales/{period}`,
`/settings`, `/backups`, `/nlp/command`, plus the `GET /api/v1/health`
probe (`isApiAvailable()`).

**Demo mode:** when the backend is unreachable, the app runs on the demo
data in `src/data/demo.ts` (the 15 products, 5 categories and canned
dashboard aggregates from v18) and shows a "Demo mode" badge. The canned
dashboard aggregates do **not** sum from the demo products (v18 shows
1,250 total products vs 15 demo products) — they are labelled demo figures,
never live data. Demo sign-in (any non-empty credentials) is local-only,
stored in `sessionStorage`, and never touches the API.

## Voice assistant

`src/services/voice.ts` — Groq Whisper STT
(`whisper-large-v3-turbo`) and Groq Orpheus TTS
(`canopylabs/orpheus-v1-english`, voice `autumn`, `response_format: wav`).
Spoken replies are English; Whisper handles Urdu / Roman Urdu input.

**The Groq API key is entered in the app** ("Voice key" button in the
header, or the mic will prompt for it) and stored **only in that browser's
`localStorage`** under key `ndVoiceKey`. It is never hardcoded, never in
code, and never sent anywhere except `api.groq.com`. Keys must start with
`gsk_`. Enter it again on another computer or browser.

## Project layout

```
src/
  main.tsx            entry (BrowserRouter, providers, CSS imports)
  App.tsx             routes + auth guard
  layouts/MainLayout.tsx   sidebar / header / fixed mic / voice bar / toasts
  pages/              one file per route — Dashboard, Products, Categories,
                      Inventory, Purchases (incl. Suppliers), Sales, POS,
                      Customers, Expenses, Reports, Employees & roles,
                      Backup & Restore, Settings, Login
                      (`PlaceholderPage.tsx` is unused; kept only as a
                      fallback component)
  styles/
    tokens.css        exact :root variables from v18
    global.css        v18 <style> block ported verbatim
    scaffold.css      tiny React-shell additions (see header comment)
  types/index.ts      Product, Category, Customer, Sale, Expense, …
  data/demo.ts        DEMO seed data + status helper + whole-word matcher
  services/
    api.ts            typed API layer (real endpoints only)
    voice.ts          Groq STT/TTS + command-answer logic from v18
  hooks/
    useToast.ts  useAuth.ts  useVoice.ts
```

## Notes for screen workers

- Replace the placeholder page in `src/pages/` — do not touch the router
  or layout shell. Pages receive no props; use the hooks/services above.
- `src/styles/global.css` is verbatim v18 CSS: reuse its class names
  (`.panel`, `.btn`, `.nd-*`, `.pr-*`, …). Do not change values in
  `tokens.css`/`global.css` without a design decision.
- The v18 palette in `tokens.css` is the file's actual palette
  (petrol `#0F172A` / teal `#059669`), **not** the master-prompt palette
  (`#174C35` / `#368653` / `#F5F7F0`). The mic button itself is forest
  `#174C35` per v18's mic rules. Flag any palette change as a decision.
- The header search navigates to `/products` with `{ state: { query } }`;
  the Products worker should read `location.state.query` into its search box.
- The dashboard worker owns `#ndLowStockCard`; the layout flashes it
  (`.nd-flash-card`) for "low stock" voice commands.
- Voice states `Clarification` / `Confirmation` / `Executing` exist in the
  `VoiceState` type but are not driven by `useVoice` yet.
