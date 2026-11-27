# InvestAdvisor — Architectural Blueprint (Family App Hub Edition)

> **Disclaimer:** InvestAdvisor is an analytical and educational financial modeling tool. It is **not** a licensed fiduciary, registered investment advisor, or tax/Shariah legal authority, and does not provide regulated financial, tax, or investment advice.

---

## 1. Vision & Strategic Positioning

**InvestAdvisor** (`appId: "invest-advisor"`) is a privacy-first, local-first investment modeling, individual stock forecasting, and AI advisory web application built as a first-class member of the **Family App Hub** (`https://family-app-hub.m-maniruzzaman.workers.dev`).

It evolves and unifies the existing standalone prototype at `~/projects/invest-advisor` (Next.js + FastAPI + LangGraph + Lemonade Server) with the **Family App Hub Universal Standards** (`app_launcher_dashboard/AGENT_REQUIREMENTS.md`):

- **100% Standalone Browser & Cloudflare Edge Mode (Default):** All 7 quantitative modules run natively in the browser via pure TypeScript engines with **24/7 Live Yahoo Finance data** served through a lightweight **Cloudflare Edge Worker (`worker/index.js`)** (`/api/market/quote`, `/api/market/quotes`, `/api/market/history` — same zero-origin pattern as `HalalScreener`), backed by `hub-core.js` persistence and on-device **WebLLM (`webllm-hub.js`)** via WebGPU.
- **Optional Local Power Mode (Workstation Sidecar):** When running locally (e.g., Ubuntu AMD Strix Halo workstation), users can optionally connect a local OpenAI-compatible server (**Lemonade Server** `http://localhost:13305/api/v1`, **Ollama**, or **llama.cpp**) for larger 32B+ models.
- **Seamless Family Hub Interoperability:** Connects via private URL hash handoffs (`#handoff=`) and `hub-core.js` to **Retira**, **ZakatCalc**, **HalalScreener**, **ClearMint**, and **MirathGuide**.

---

## 2. Core Feature Modules (Ported & Enhanced from `~/projects/invest-advisor`)

All 7 analytical modules from the existing `~/projects/invest-advisor` codebase are preserved and upgraded for browser-first execution + Progressive Disclosure ("Simple First, Advanced on Demand"):

### 2.1 Portfolio Allocation, Risk Metrics & Rebalancing (`PortfolioTab`)
- Track holdings across **6 asset classes** (`US Equity`, `International Equity`, `Fixed Income`, `Real Estate`, `Commodities`, `Cash`) and **3 account types** (`Taxable`, `Tax-Deferred`, `Roth`), plus optional Zakat treatment tags.
- Compute total value, cost basis, unrealized gain/loss, expected annual return, annualized volatility, **Sharpe ratio**, **Sortino ratio**, **max drawdown**, **portfolio beta**, weighted dividend yield, weighted expense ratio, and **Herfindahl concentration index (HHI)**.
- Generate exact drift-based **`BUY` / `SELL` / `HOLD` rebalancing trades** with configurable drift threshold (`±2%` default) and optional new cash deployment.

### 2.2 Individual Stock Growth Forecast (`StockGrowthTab`)
Ported and extended from `~/projects/invest-advisor/backend/app/services/stock_growth.py` & `StockGrowthTab.tsx`:
- **Quick Ticker Chips & Manual/Live Lookup:** One-tap presets (`NVDA`, `MSFT`, `AAPL`, `AMZN`, `GOOGL`, `AVGO`, `BRK-B`, `JPM`, `JNJ`, `VOO`) backed by a bundled offline baseline catalog (or live `yfinance` when optional local API is connected).
- **Bear / Base / Bull Fundamental Trajectory:**
  - Mean-reverting base EPS growth inferred from historical CAGR (`0.55 * hist_cagr + 0.45 * 0.09`, clamped `[3%, 28%]`) with full user overrides.
  - Smooth P/E multiple transition from current P/E to Bear (`0.80x`, floor `10x`), Base (`0.95x` if `>28x`), and Bull (`1.12x`, cap `48x`) exit multiples.
  - Optional **DRIP (dividend reinvestment)** compounding toggle and projected dollar value of an initial investment.
- **2-Stage DCF Intrinsic Value & Margin of Safety:** Discounted EPS/FCF cash flows over the horizon + Gordon Growth terminal value with guardrails (`discountRate >= terminalGrowthRate + 2%`) and optional 2D sensitivity heatmap (growth rate vs. discount rate).
- **Stochastic Monte Carlo Price Cone (GBM):** Seeded Geometric Brownian Motion (`1,500` runs default) producing `P10 / P50 / P90` fan charts, **probability of positive return**, and **probability of 2x** over the chosen horizon (`1–15` years).

### 2.3 Monte Carlo & Retirement Drawdown Simulator (`MonteCarloTab`)
- Two-phase simulation (**Accumulation → Retirement**) with separate pre-retirement and in-retirement return/volatility assumptions, inflation adjustment, Social Security/pension offsets, and seeded deterministic runs (`100–10,000`).
- Outputs **Probability of Success**, **Safe Withdrawal Rate (SWR) estimate**, median retirement balance, median terminal wealth, `P10 / P25 / P50 / P75 / P90` wealth fan chart, and median depletion year (if any).
- One-click **`"Send to Retira ↗"`** handoff to run deeper tax/Roth-conversion retirement modeling.

### 2.4 Stock & ETF Screener (`ScreenerTab`)
- Screen equities and ETFs by `asset_type` (`All` / `ETF` / `Equity`), `max_pe`, `min_dividend_yield`, `max_beta`, and `max_expense_ratio`, sorted by composite quality score, 1Y return, Sharpe, dividend yield, P/E, or volatility.
- Works offline with a curated ETF/equity dataset and upgrades automatically to live `yfinance` data when the local FastAPI sidecar is connected.
- Cross-link any screened ticker directly into **Stock Growth Forecast** or **HalalScreener** (`https://halal-stock-screener.pages.dev/`).

### 2.5 Strategy Backtester (`BacktestTab`)
- Compare custom portfolio weights against benchmarks (`SPY`, `AGG`, `60/40`) over `1–20` years with selectable rebalancing frequency (`none`, `monthly`, `quarterly`, `annual`).
- Renders cumulative growth curves, drawdown curves, and summary metrics (Total Return, CAGR, Volatility, Sharpe, Sortino, Max Drawdown, Final Value).
- Fetches **live Yahoo Finance monthly historical closes** via `/api/market/history` on Cloudflare's edge (with automatic offline correlated factor fallback when offline).

### 2.6 Tax-Aware Modeling (`TaxTab`)
- **Tax-Loss Harvesting (TLH) Scanner:** Filters `Taxable` lots exceeding the minimum loss threshold, distinguishes `Short-Term` (`days_held < 365`) vs. `Long-Term` tax rates, estimates tax savings, warns on the **30-day wash-sale window**, and suggests correlated non-substantially-identical replacement ETFs (`VTI→ITOT`, `VOO→VV`, `VXUS→IXUS`, `BND→AGG`, `VNQ→SCHH`, `QQQ→VUG`, `SCHD→VYM`, `IWM→VB`, `GLD→IAU`).
- **Withdrawal Sequencing Comparator:** Compares **Conventional** (`Taxable → Tax-Deferred → Roth`), **Pro-Rata**, and **Tax-Bracket-Fill** strategies across Taxable, Tax-Deferred, and Roth balances, reporting total taxes paid, ending after-tax wealth, years funded, effective tax rate, and tax savings vs. worst strategy.

### 2.7 Local AI Advisor — WebLLM First + Optional Local Multi-Agent Backend (`AgentChatTab`)
- **Primary Mode — Browser-Native WebLLM (`@mlc-ai/web-llm` + `webllm-hub.js`):**
  - Connects to the centralized Family App Hub model registry at `https://family-app-hub.m-maniruzzaman.workers.dev/webllm-hub.js` and `models.json` via `syncWebLLMModels(webllm, { appId: "invest-advisor" })`.
  - Default model: `Qwen2.5-3B-Instruct-q4f16_1-MLC` (desktop) / `SmolLM2-1.7B-Instruct-q4f16_1-MLC` (mobile, auto-capped at `2600 MB` VRAM); optional pro desktop models `Qwen2.5-7B-Instruct-q4f16_1-MLC` and `DeepSeek-R1-Distill-Qwen-7B-q4f16_1-MLC`.
  - Displays WebGPU availability, download size, `Cached ✓` badge, automatic deprecated-model cache purging, and Web Worker execution (`CreateWebWorkerMLCEngine`) so charts/sliders stay fluid.
  - Receives a compact, structured quantitative snapshot (portfolio metrics, rebalance trades, TLH opportunities, active stock forecast) for grounded Q&A and stress-test narration.
- **Secondary Mode — Local OpenAI-Compatible / LangGraph Multi-Agent Backend (Optional):**
  - Connects to the existing FastAPI + LangGraph 3-node workflow (`Quant Analyst → Risk & Tax Reviewer → Advisor Synthesizer` with SSE streaming via `/api/agent/stream`) powered by **Lemonade Server** (`http://localhost:13305/api/v1`, e.g., `Qwen2.5-7B-Instruct-Hybrid` / `Qwen2.5-32B-Instruct-Hybrid`), **Ollama**, or **llama.cpp**.
- **Zero-AI Deterministic Fallback (Always Available):**
  - If WebGPU is unavailable and no local server is running, generates an instant deterministic quantitative brief covering risk profile, diversification, rebalancing drift, and TLH actions—ensuring 100% functionality on every phone and laptop.

---

## 3. Family App Hub Integration & Cross-App Interoperability

### 3.1 Shared SDKs (`hub-core.js` & `webllm-hub.js`)
InvestAdvisor imports the shared CORS-enabled ES modules directly from `family-app-hub`:
- `https://family-app-hub.m-maniruzzaman.workers.dev/hub-core.js`
  - `initHubApp({ appId: "invest-advisor", appName: "InvestAdvisor", appVersion: "1.0.0", storageVersion: 1, defaultState, migrateState, onReceiveState, onReceiveHandoff })`
  - Provides versioned `localStorage` (`invest-advisor_state_v1`), standardized JSON backup envelope (`hubSchemaVersion: "1.0"`), `#state=` QR/device transfer URLs, `#handoff=` cross-app launcher, redacted diagnostics ring buffer (`invest-advisor_diagnostics_v1`), `escapeHtml()`, `clampNumber()`, `shareSummary()`, and `toast()`.
- `https://family-app-hub.m-maniruzzaman.workers.dev/webllm-hub.js`
  - Centralizes WebLLM catalog sync, mobile VRAM filtering, `.cached` detection, and deprecated cache eviction.

### 3.2 Cross-App `#handoff=` Matrix (Private URL Hashes — Zero Server Logging)

| Direction | Sibling App | Live URL (`HUB_APPS`) | Payload & User Flow |
| :--- | :--- | :--- | :--- |
| **Outbound →** | **Retira** (`retira`) | `https://retira-financial.m-maniruzzaman.workers.dev/` | *"Model Retirement in Retira ↗"* — Passes `taxableBalance`, `taxDeferredBalance`, `rothBalance`, `totalPortfolioValue`, `expectedReturn`, `volatility`, `dividendYield`, and `annualContribution`. |
| **Outbound →** | **ZakatCalc** (`zakat-calc`) | `https://zakatcalc-premium.vercel.app` | *"Calculate Zakat on Holdings ↗"* — Passes zakatable equity market values, cash equivalents, gold/commodities, per-holding `zakatCategory` & `zakatRatio` (e.g., 30% long-term equity rule or 100% trading), and optional dividend purification notes. |
| **Outbound →** | **HalalScreener** (`halal-screener`) | `https://halal-stock-screener.pages.dev/` | *"Screen Holdings for Shariah Compliance ↗"* — Passes portfolio ticker list or active Stock Growth ticker for AAOIFI / Dow Jones compliance screening. |
| **Outbound →** | **MirathGuide** (`mirath-guide`) | `https://mirath-guide.m-maniruzzaman.workers.dev` | *"Send Portfolio Summary to Estate Worksheet ↗"* — Passes categorized investment & retirement account balances (`taxable`, `taxDeferred`, `roth`, `cash`). |
| **Inbound ←** | **ClearMint** (`clear-mint`) / **HalalScreener** / **Retira** | `onReceiveHandoff` | Accepts investment account balances from `ClearMint`, screened ticker lists from `HalalScreener`, or retirement horizon/target nest egg from `Retira` to pre-populate portfolio/Monte Carlo inputs. |

### 3.3 Post-Publish Registration in `~/projects/family-hub/app_launcher_dashboard`
When deployed to Cloudflare Workers (`https://invest-advisor.m-maniruzzaman.workers.dev`):
1. **`index.html` (`APPS` array):** Add card with `id: "invest-advisor"`, `name: "InvestAdvisor"`, `category: "Finance"`, `badge: "Live"`, `usesWebLLM: true`, `icon: "📊"`, `accent: "from-emerald-500/20 to-sky-500/10 border-emerald-500/30"`.
2. **`hub-core.js` (`HUB_APPS`):** Add `"invest-advisor": "https://invest-advisor.m-maniruzzaman.workers.dev"`.
3. **`models.json`:** Add `"invest-advisor": "Qwen2.5-3B-Instruct-q4f16_1-MLC"` under `defaults.apps` and include `"invest-advisor"` in desktop pro/reasoning model `apps` arrays.
4. **`README.md`, `app-ideas.md`, & `sw.js`:** Document live URL, bump `CACHE_NAME`, and deploy `family-app-hub` via `npx wrangler deploy`.

---

## 4. System Architecture

```mermaid
flowchart TB
    Hub["Family App Hub (app_launcher_dashboard)"]
    Retira["Retira (Retirement)"]
    Zakat["ZakatCalc (Zakat)"]
    Halal["HalalScreener (Shariah)"]
    ClearMint["ClearMint (Budgets/Net Worth)"]

    subgraph InvestAdvisor["InvestAdvisor PWA (Archetype C — Cloudflare Workers Static Assets)"]
        UI["3-Second Hero + 7 Interactive Tabs + Progressive Disclosure"]
        QuantTS["Pure TS Quant Engines (Portfolio, Stock Growth, DCF, MC, Backtest, TLH, Withdrawal)"]
        WebLLM["WebLLM Engine (@mlc-ai/web-llm + webllm-hub.js)"]
        HubSDK["Hub Core Adapter (hub-core.js: Storage, Backup, #state=, #handoff=, Diagnostics)"]
    end

    subgraph OptionalLocal["Optional Workstation Sidecar (from ~/projects/invest-advisor)"]
        FastAPI["FastAPI Backend (:8001) — yfinance, pandas, scipy, LangGraph"]
        Lemonade["Lemonade Server (:13305/api/v1) / Ollama / llama.cpp"]
    end

    Hub <-->|"hub-core.js & webllm-hub.js"| HubSDK
    HubSDK <-->|"#handoff= URL Hash"| Retira
    HubSDK -->|"#handoff= URL Hash"| Zakat
    HubSDK <-->|"#handoff= URL Hash"| Halal
    ClearMint -.->|"#handoff= Balances"| HubSDK
    UI --> QuantTS
    UI --> WebLLM
    UI --> HubSDK
    QuantTS -.->|"Optional Live Mode"| FastAPI
    FastAPI -.->|"Optional Multi-Agent LLM"| Lemonade
```

### Tech Stack (Archetype C — Bundled Framework App + Cloudflare Workers Static Assets)
- **Frontend:** Vite + React + TypeScript (`strict: true`) + Tailwind CSS (dark `bg-slate-950` `#090d16`, `bg-slate-900/90` cards, `emerald`/`sky`/`purple` finance accents) + `recharts` + `lucide-react`. *(Static output to `./dist` deployed via `wrangler.jsonc` — zero SSR server required, instant PWA offline support.)*
- **On-Device AI:** `@mlc-ai/web-llm` + `webllm-hub.js` (Web Worker execution) + unified `LLMProvider` interface supporting optional localhost OpenAI-compatible servers.
- **Hub Integration:** `hub-core.js` (`initHubApp`, `#state=`, `#handoff=`, JSON backup, diagnostics, WhatsApp share).
- **Testing:** Vitest unit tests for all pure TypeScript quantitative engines and hub payload adapters.
- **Optional Local Backend:** Existing FastAPI/LangGraph service (`~/projects/invest-advisor/backend`, port `8001`) usable as an opt-in "Local Power Mode" toggle in Advanced Settings.

---

## 5. UX & Progressive Disclosure Design ("Simple First, Advanced on Demand")

1. **Header Bar:** `⊞ Family Hub` link (`https://family-app-hub.m-maniruzzaman.workers.dev`), `🔒 Local-First` badge, `✨ Sample Data`, `💾 Export / Import`, `📱 QR Transfer (#state=)`, `🧠 AI Advisor`, `📤 Share / Print`.
2. **3-Second Primary Card:** Immediately shows **Total Portfolio Value**, **Projected 10Y / Retirement Median**, **Sharpe & Risk Score**, and **Actionable Next Step** (top rebalance or TLH savings), with plain-English tooltips `(?)` for financial terms (Sharpe, Sortino, HHI, DCF Margin of Safety, Wash-Sale Rule).
3. **One-Tap `"Load Sample Data"`:** Pre-loads a realistic multi-account portfolio (`VTI`, `VXUS`, `BND`, `VNQ`, `SCHD`, `MSFT`, `SGOV`) across Taxable, Tax-Deferred, and Roth accounts so every tab works in 1 second.
4. **Collapsible Advanced Settings:** Tax brackets, DCF discount/terminal rates, Monte Carlo simulation count/seed, WebLLM model picker, optional FastAPI/Lemonade local endpoint URLs, and `"Copy Debug Report"` live inside collapsible drawers.
5. **Print & WhatsApp Ready:** `@media print` produces a clean 1-page Investment & Stock Forecast Worksheet; `"Share Summary"` copies a formatted plain-text brief.

---

## 6. Phased Implementation Roadmap

### Phase 1 — Archetype C Scaffold, Hub SDK & Pure TS Quantitative Engines
- Initialize Git (`git init -b main`), `.gitignore`, `wrangler.jsonc`, PWA assets (`public/manifest.json`, network-first `public/sw.js`, `icon-192.png`, `icon-512.png`), and `AGENTS.md` (synced with `AGENT_REQUIREMENTS.md`).
- Wire `hub-core.js` (`initHubApp`, versioned storage, JSON export/import, `#state=` QR transfer, redacted diagnostics, sample data).
- Port & test pure TypeScript quantitative engines (`src/lib/finance/`) matching `~/projects/invest-advisor/backend/app/services/`:
  - `portfolio.ts` (metrics, Sharpe/Sortino/HHI, drift rebalancing)
  - `stockGrowth.ts` (Bear/Base/Bull EPS+P/E, 2-stage DCF, Margin of Safety, GBM Monte Carlo, DRIP, sensitivity matrix)
  - `monteCarlo.ts` (two-phase accumulation/retirement drawdown, SWR estimate)
  - `screener.ts` & `backtest.ts` (offline baseline catalog + monthly historical returns)
  - `tax.ts` (TLH scanner + correlated ETF replacements + 3-strategy withdrawal sequencing)
- Build responsive 3-Second Hero + 7-tab UI with Recharts and `@media print` stylesheet.

### Phase 2 — Centralized WebLLM (`webllm-hub.js`) & Unified Local AI Advisor
- Integrate `@mlc-ai/web-llm` in a Web Worker using `syncWebLLMModels(webllm, { appId: "invest-advisor" })`.
- Build `LLMProvider` abstraction supporting: (1) WebLLM in-browser WebGPU, (2) optional local OpenAI-compatible server (`Lemonade Server` / `Ollama` / `llama.cpp`), and (3) instant deterministic quantitative brief fallback.
- Support context-aware prompts for both **Portfolio Audit** and **Individual Stock Growth Stress-Testing**.

### Phase 3 — Cross-App `#handoff=` Integration & Hub Registration
- Build Hub Handoff strip & outbound `#handoff=` launchers for **Retira**, **ZakatCalc**, **HalalScreener**, and **MirathGuide**, plus `onReceiveHandoff` hydration for incoming payloads.
- Add Zakat category tagging (`cash_equivalent`, `short_term_trade`, `long_term_equity`, `gold_silver`, `exempt`) and optional purification ratio per holding.
- Deploy to Cloudflare Workers (`npx wrangler deploy`) and register in `~/projects/family-hub/app_launcher_dashboard` (`index.html`, `hub-core.js`, `models.json`, `README.md`, `sw.js`).

### Phase 4 — Optional Local Power Mode (FastAPI + `yfinance` + LangGraph Sidecar)
- Add an opt-in **"Local Quant Backend"** toggle in Advanced Settings (`http://localhost:8001` default) that seamlessly upgrades quotes, screener fundamentals, stock growth history, backtesting, and SSE LangGraph agent streaming to the local Python/FastAPI service from `~/projects/invest-advisor/backend`.
