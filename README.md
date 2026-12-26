# Dharti Agri Rentals (`DhartiAgri-React-App`)

Farm machinery rental operations, fair-queue scheduler, operator PWA, zero-GST billing, digital khata, small-tools checkout, maintenance tracking, and owner analytics.

## Folder Layout (Inside `DhartiAgri\`)

- **`DhartiAgri-React-App\`** — Full project source code (give the ZIP of this folder to a trusted teammate/friend so they have full code access).
- **`Create Ready-To-Send Zip.bat`** — Creates `DhartiAgri-React-App.zip` cleanly without `node_modules`, `dist`, `data`, or `.env` secrets.
- **`Create Deploy-Only Package.bat`** — Runs `npm run build:deploy-only` to generate `DhartiAgri-Deploy-Only\` (and `DhartiAgri-Deploy-Only.zip`) containing only minified runtime bundles (`dist/`, `server.mjs`, `api/index.mjs`) with **zero `src/` or `server/` TypeScript source files**.

## Quick Start (Windows / Laptop & Mobile)

1. Open `DhartiAgri-React-App\` and double-click **`Open Dharti Agri.bat`** (or run `npm install` then `npm run dev`).
2. Open `http://localhost:3000` on laptop, or the printed LAN IP URL on mobile over the same Wi-Fi.
3. Default demo credentials:
   - **Owner / Manager:** Temporary password `1234` (changeable or resettable anytime in **Settings → Security**).
   - **Operator / Mechanic / Store / Farmer:** Passwordless quick access by default.

## Using Gemini AI (Optional)

To enable **Extract with Gemini**, voice-note transcription, and **Morning Brief**:
- Sign in as **Owner** → **Settings → Rates & Rules → Gemini AI Key (Optional)** and save your own Gemini API key.
- Your key stays only on the running server (`data/dharti-auth.json`, gitignored) and is never exposed to browsers or included in ZIP/GitHub exports.

## Deploying Without Sharing Readable Source Code

- **Recommended (Best protection):** Push `DhartiAgri-React-App` to a **Private** GitHub repository connected to Vercel (or another host) and set `SESSION_SECRET` (and optional `GEMINI_API_KEY`) in Project Environment Variables.
- **Public / Runtime-only upload:** Run **`Create Deploy-Only Package.bat`** (or `npm run build:deploy-only`) to generate `DhartiAgri-Deploy-Only\`, which contains only minified client assets (`dist/` with sourcemaps disabled) and compiled `server.mjs` / `api/index.mjs` — excluding `src/`, `server/*.ts`, `tests/`, `.env*`, and `data/`.
  > Note: Web browsers always download compiled frontend JavaScript to run React UIs, so keep sensitive secrets and business rules on the server (`SESSION_SECRET`, `GEMINI_API_KEY`, server API endpoints).
