# InvestAdvisor — Family App Hub Edition

A privacy-first, local-first investment portfolio simulator, individual stock growth forecaster, Monte Carlo retirement drawdown engine, tax-loss harvesting scanner, and on-device **WebLLM** AI advisor built for the **Family App Hub**.

> **Disclaimer:** InvestAdvisor is an analytical and educational financial modeling tool. It is not a licensed fiduciary and does not provide regulated financial, tax, or investment advice.

## Features
1. **Portfolio & Rebalance**: Multi-asset & multi-account (`Taxable`, `Tax-Deferred`, `Roth`) risk metrics (Sharpe, Sortino, Volatility, Beta, Max Drawdown, HHI), Zakat tagging, and drift-based BUY/SELL/HOLD trade generation.
2. **Individual Stock Growth Forecast**: Bear/Base/Bull EPS & P/E multiple trajectories, 2-stage DCF intrinsic value + Margin of Safety + 3×3 sensitivity matrix, DRIP compounding toggle, and seeded GBM Monte Carlo price cones (`P10`/`P50`/`P90`).
3. **Monte Carlo Retirement Drawdown**: Two-phase Accumulation → Retirement simulation with inflation, Social Security offsets, SWR estimate, and `P10`–`P90` wealth fan chart.
4. **ETF & Stock Screener**: Filter by asset type, P/E, dividend yield, beta, and quality score; jump directly into Stock Growth Forecast or HalalScreener.
5. **Strategy Backtester**: Compare portfolio weights against `SPY`, `AGG`, or `60/40` across rebalancing frequencies.
6. **Tax & Zakat Modeling**: Tax-Loss Harvesting scanner with correlated replacement ETFs & 30-day wash-sale warnings, 3-strategy Withdrawal Sequencing comparator, and Zakat breakdown.
7. **On-Device WebLLM & Local AI Advisor**: Synced with the central Family App Hub registry (`webllm-hub.js` / `models.json`) for in-browser WebGPU inference, with optional local Lemonade/Ollama server support and instant deterministic quantitative fallback.
8. **Family App Hub Interoperability**: Private URL hash (`#handoff=` & `#state=`) integration with **Retira**, **ZakatCalc**, **HalalScreener**, and **MirathGuide**, plus standardized JSON backup/restore and redacted diagnostics.

## Local Development & Deployment
```bash
npm install
npm run dev         # Local dev server on http://localhost:3001
npm run typecheck   # TypeScript strict check
npm test            # Vitest unit tests
npm run build       # Production static bundle -> ./dist
npx wrangler deploy # Deploy to Cloudflare Workers Static Assets
```
