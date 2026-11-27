# GEMINI.md — InvestAdvisor Project Guide (Family App Hub Edition)

This document defines the architecture, coding standards, and ecosystem rules for AI assistants and developers building **InvestAdvisor** (`~/projects/family-hub/InvestAdvisor`).

> **Mandatory Ecosystem Baseline:** Every decision here must stay aligned with `~/projects/family-hub/app_launcher_dashboard/AGENT_REQUIREMENTS.md` and [blueprint.md](./blueprint.md).

---

## 1. Project Context & Reference Codebases

- **App ID / Slug:** `invest-advisor` (`InvestAdvisor`)
- **Workspace:** `~/projects/family-hub/InvestAdvisor`
- **Archetype:** **Archetype C (Bundled Framework App — Vite + React + TypeScript + WebLLM)** deployed to **Cloudflare Workers Static Assets** (`wrangler.jsonc` → `./dist`).
- **Reference Implementation:** `~/projects/invest-advisor` contains the earlier local-only Next.js + FastAPI + LangGraph prototype with 7 working modules (`portfolio.py`, `stock_growth.py`, `monte_carlo.py`, `screener.py`, `backtest.py`, `tax.py`, `agents/graph.py`).
  - **Key Upgrade for Family Hub:** Port the quantitative engines into pure TypeScript (`src/lib/finance/`) so InvestAdvisor runs **100% client-side in the browser** (deployable to Cloudflare Workers & offline PWA) with **WebLLM (`webllm-hub.js`)** as the primary local AI engine, while keeping the FastAPI/Lemonade Server stack as an **opt-in Local Power Mode**.
- **Regulatory Framing:** Always present all outputs, charts, and AI responses as analytical and educational modeling—never regulated fiduciary financial, tax, or Shariah legal advice.

---

## 2. Mandatory Family App Hub Standards

1. **Use Shared Hub SDKs (No Duplicate Boilerplate):**
   - **Core App SDK:** `https://family-app-hub.m-maniruzzaman.workers.dev/hub-core.js`
     - Initialize via `initHubApp({ appId: "invest-advisor", appName: "InvestAdvisor", appVersion, storageVersion: 1, defaultState, migrateState, onReceiveState, onReceiveHandoff })`.
     - Use its built-in versioned `localStorage`, JSON backup envelope (`hubSchemaVersion: "1.0"`), `#state=` URL/QR device transfer, `#handoff=` cross-app launcher, redacted diagnostics ring buffer (`invest-advisor_diagnostics_v1`), `escapeHtml()`, `clampNumber()`, and `shareSummary()`.
   - **Central WebLLM SDK:** `https://family-app-hub.m-maniruzzaman.workers.dev/webllm-hub.js` + `models.json`
     - Never hardcode a static WebLLM model list inside the app.
     - Always call `syncWebLLMModels(webllm, { appId: "invest-advisor" })` to pull curated models, mobile VRAM caps (`2600 MB`), `.cached` flags, and auto-purge deprecated weights.
2. **Progressive Disclosure ("Simple First, Advanced on Demand"):**
   - Default view follows the **3-Second Rule**: essential inputs + high-contrast headline KPI cards + plain-English `(?)` tooltips for financial terms (Sharpe, Sortino, HHI, DCF Margin of Safety, Wash-Sale Rule).
   - Tuck advanced knobs (tax brackets, DCF discount/terminal rates, Monte Carlo seed/run count, WebLLM model picker, optional FastAPI/Lemonade URLs, debug diagnostics) inside collapsible drawers or secondary tabs.
   - Include a prominent one-tap **`"Load Sample Data"`** button on the empty/initial state.
3. **Unified Visual & Navigation Chrome:**
   - Dark canvas `bg-slate-950` (`#090d16`), `bg-slate-900/90` cards, `border-slate-800`, `emerald` / `sky` / `purple` finance accents, WCAG AA contrast, `>= 44×44px` mobile tap targets.
   - Header must include **`⊞ Family Hub`** linking to `https://family-app-hub.m-maniruzzaman.workers.dev`, plus compact actions for **Export/Import**, **QR Transfer**, **AI Advisor**, and **Share / Print** (`@media print` clean 1-page worksheet).
4. **Privacy & Security by Default:**
   - All financial figures stay on-device (`localStorage` / `IndexedDB`).
   - Never put financial numbers in URL query strings (`?amount=...`); only use URL hashes (`#state=`, `#handoff=`) which never hit server logs.
   - Escape all untrusted strings (`escapeHtml()`) and validate/clamp all numeric inputs (`clampNumber()` / `Number.isFinite()`).
   - All external `<a>` links must include `rel="noopener noreferrer"`.
5. **100% Functional Without AI or Backend:**
   - All 7 quantitative tabs must work instantaneously without WebGPU, model downloads, or a local Python server.
   - Display download size & `Cached ✓` badge before downloading WebLLM weights; run WebLLM in a Web Worker (`CreateWebWorkerMLCEngine`) with cancel/unload controls.

---

## 3. Target Directory Structure (Archetype C)

```text
InvestAdvisor/
├── blueprint.md                 # Master architecture & phased roadmap
├── gemini.md                    # This developer & AI working guide
├── AGENTS.md                    # Symlink/copy of app_launcher_dashboard/AGENT_REQUIREMENTS.md
├── public/
│   ├── manifest.json            # Relative paths ("./"), theme_color "#090d16"
│   ├── sw.js                    # Network-first Service Worker with versioned CACHE_NAME
│   ├── icon-192.png             # 192×192 maskable PNG
│   └── icon-512.png             # 512×512 maskable PNG
├── src/
│   ├── components/              # Header, 3-Second Hero, 7 Tabs, HubHandoffStrip, AIDrawer, DiagnosticsModal
│   ├── lib/
│   │   ├── finance/             # Pure TS math (zero DOM/React deps):
│   │   │                        #   portfolio.ts, stockGrowth.ts, monteCarlo.ts,
│   │   │                        #   screener.ts, backtest.ts, tax.ts, prng.ts
│   │   ├── data/                # Curated offline ETF/stock baseline catalog & sample portfolio
│   │   ├── ai/                  # LLMProvider interface, webllm.ts (webllm-hub.js),
│   │   │                        #   localServer.ts (Lemonade/Ollama/FastAPI), fallbackAdvisor.ts
│   │   └── hub/                 # hub-core.js wrapper, Retira/ZakatCalc/HalalScreener/MirathGuide handoffs
│   ├── types/                   # Strict TypeScript schemas
│   ├── App.tsx
│   └── main.tsx
├── tests/                       # Vitest unit tests (finance math, PRNG determinism, hub handoffs)
├── package.json
├── wrangler.jsonc               # Cloudflare Workers Static Assets -> "./dist"
├── .gitignore
└── README.md
```

---

## 4. Quantitative & Engineering Standards

- **Strict TypeScript:** Enable `"strict": true`, avoid `any`, and document numeric units in type comments (e.g., `expectedReturn: number; // annual decimal, 0.075 = 7.5%`).
- **Deterministic Seeded PRNG:** All Monte Carlo simulations (`monteCarlo.ts` and `stockGrowth.ts` GBM price cones) must accept an optional numeric `seed` (default `42`) using a deterministic PRNG + Box-Muller transform so results are reproducible in unit tests and stable in UI charts.
- **Mathematical Guardrails:**
  - In DCF (`stockGrowth.ts`): enforce `discountRate >= terminalGrowthRate + 0.02` so terminal value never divides by zero or turns negative.
  - In Monte Carlo: guarantee `P10 <= P25 <= P50 <= P75 <= P90` and clamp negative balances to `0`.
  - In Tax-Loss Harvesting: filter strictly to `Taxable` accounts and verify `days_held < 365` for short-term vs. long-term rate selection.
- **Unit Test Coverage:** Every module in `src/lib/finance/` and `src/lib/hub/` must have Vitest tests in `tests/` verifying nominal calculations, boundary cases, and `#handoff=` encode/decode round-trips.

---

## 5. Sibling App Handoff Targets (`HUB_APPS`)

Use `app.handoffTo(targetAppId, payload)` from `hub-core.js` (never hardcode duplicate URL maps when `hub-core.js` provides `HUB_APPS`):
- **`retira`** (`https://retira-financial.m-maniruzzaman.workers.dev/`): Portfolio balances by tax bucket (`taxable`, `taxDeferred`, `roth`), expected return, volatility, dividend yield, annual contribution.
- **`zakat-calc`** (`https://zakatcalc-premium.vercel.app`): Zakatable holdings breakdown (`cash_equivalent`, `short_term_trade`, `long_term_equity`, `gold_silver`, `exempt`), configurable zakatable ratio, and dividend purification notes.
- **`halal-screener`** (`https://halal-stock-screener.pages.dev/`): Ticker list or active individual stock ticker for AAOIFI/Dow Jones Shariah screening.
- **`mirath-guide`** (`https://mirath-guide.m-maniruzzaman.workers.dev`): High-level investment & retirement asset buckets for estate worksheet pre-fill.

---

## 6. Git, Deployment & Hub Registration Workflow

1. **Git Hygiene:** Initialize with `git init -b main` and `.gitignore` before the first commit. Use Conventional Commits (`feat:`, `fix:`, `feat(interop):`, `chore(pwa):`). Never commit `.env*`, `.wrangler/`, `dist/`, or secrets.
2. **Workstation Environment (Ubuntu AMD Strix Halo):**
   - Use **Node.js ≥ 22 LTS** for Vite builds, Vitest, and `npx wrangler deploy`.
   - For WebGPU/WebLLM testing in Linux Chromium/Chrome, verify `navigator.gpu` (launch with `--enable-features=Vulkan --enable-unsafe-webgpu` if needed).
3. **Verification Before Commit/Deploy:** Run typecheck, unit tests, and production build (`npm run typecheck && npm test && npm run build`).
4. **Post-Publish Hub Registration:** After `npx wrangler deploy`, register `invest-advisor` in `~/projects/family-hub/app_launcher_dashboard`:
   - Add card to `APPS` in `index.html` (`usesWebLLM: true`, `category: "Finance"`).
   - Add URL to `HUB_APPS` in `hub-core.js`.
   - Add `"invest-advisor": "Qwen2.5-3B-Instruct-q4f16_1-MLC"` to `defaults.apps` in `models.json`.
   - Update `README.md` / `app-ideas.md`, bump `CACHE_NAME` in `sw.js`, and deploy `family-app-hub`.
