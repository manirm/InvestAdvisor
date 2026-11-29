import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Coins,
  Gauge,
  HelpCircle,
  Receipt,
  Search,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";

type SectionId =
  | "all"
  | "basics"
  | "quant"
  | "sentiment"
  | "halal"
  | "tax"
  | "trading"
  | "glossary";

type GlossaryCategory =
  | "All"
  | "Basics"
  | "Quant & Math"
  | "Valuation"
  | "Sentiment"
  | "Halal & Fiqh"
  | "Tax"
  | "Trading";

interface GuideTabProps {
  onNavigateTab?: (tabId: string) => void;
}

const SHARIAH_STANDARDS_TABLE = [
  {
    std: "AAOIFI (Default)",
    denom: "Market Cap",
    debt: "< 30%",
    cash: "< 30%",
    recv: "N/A (or < 49%)",
    impure: "< 5%",
    note: "Global Islamic finance benchmark (Standard 21/59); strictest debt cap.",
  },
  {
    std: "Dow Jones (DJIM)",
    denom: "24M Avg Market Cap",
    debt: "< 33%",
    cash: "< 33%",
    recv: "< 33%",
    impure: "< 5%",
    note: "Widely used by US Shariah ETFs; smooths temporary stock drops.",
  },
  {
    std: "S&P Shariah",
    denom: "36M Avg Market Cap",
    debt: "< 33%",
    cash: "< 33%",
    recv: "< 49%",
    impure: "< 5%",
    note: "Used by SP Funds (SPUS); allows higher B2B accounts receivable.",
  },
  {
    std: "MSCI Islamic",
    denom: "Total Assets",
    debt: "< 33.33%",
    cash: "< 33.33%",
    recv: "< 33.33%",
    impure: "< 5%",
    note: "Asset-based; resilient to market-cap drops, stricter on asset-light tech.",
  },
  {
    std: "FTSE Shariah",
    denom: "Total Assets",
    debt: "< 33%",
    cash: "< 33%",
    recv: "Cash+Recv < 50%",
    impure: "< 5%",
    note: "Used by Wahed HLAL (FTSE USA Shariah); balance-sheet asset focus.",
  },
];

const HALAL_ALTERNATIVES_MAP = [
  {
    conventional: "S&P 500 / Total US (VOO, SPY, VTI)",
    halal: "SPUS (SP Funds) / HLAL (Wahed)",
    role: "Core US Halal Equity Growth & Dividends",
  },
  {
    conventional: "International Stocks (VXUS, IXUS)",
    halal: "UMMA (Wahed DJ Islamic World)",
    role: "Global ex-US Shariah Diversification",
  },
  {
    conventional: "Conventional Bonds (BND, AGG, TLT)",
    halal: "SPSK (SP Funds Global Sukuk)",
    role: "Shariah-Compliant Asset-Backed Monthly Income",
  },
  {
    conventional: "REITs (VNQ, SCHH)",
    halal: "SPRE (SP Funds S&P Global REIT Sharia)",
    role: "Screened Halal Real Estate Income",
  },
  {
    conventional: "Inflation / Crisis Hedge",
    halal: "GLD / IAU (Physically Backed Gold)",
    role: "Physical Bullion Store of Value (100% Zakatable)",
  },
];

const GLOSSARY: Array<{
  term: string;
  category: Exclude<GlossaryCategory, "All">;
  plain: string;
  example: string;
}> = [
  { term: "Stock (Equity)", category: "Basics", plain: "Fractional ownership in a real company. You benefit from earnings growth and dividends.", example: "Owning 10 shares of MSFT gives you a slice of Microsoft's profits." },
  { term: "ETF (Exchange-Traded Fund)", category: "Basics", plain: "A basket of dozens or hundreds of stocks/Sukuk trading under one ticker.", example: "Buying 1 share of HLAL or SPUS diversifies across 200+ Halal US companies." },
  { term: "Dividend & Dividend Yield", category: "Basics", plain: "Cash profits shared with stockholders (usually quarterly). Yield = Annual Dividend ÷ Price.", example: "A $100 stock paying $3/year has a 3.0% dividend yield." },
  { term: "DRIP", category: "Basics", plain: "Dividend Reinvestment Plan — automatically buys more shares with your dividend cash.", example: "Compounds share count passively over 10–30 years." },
  { term: "Yield Trap vs. Dividend Growth", category: "Basics", plain: "A sky-high 8%–10% yield often signals a distressed company about to cut its payout. Healthy 1.5%–3.5% dividend growers usually win long-term.", example: "A 2.5% dividend growing 10%/yr beats a shrinking 8% yield trap." },
  { term: "Expense Ratio Drag", category: "Basics", plain: "Annual ETF fee deducted automatically. Shariah ETFs cost ~0.45%–0.50% to fund Shariah audits.", example: "0.45% (SPUS) = $4.50/yr per $1,000 invested." },
  { term: "Dollar-Cost Averaging (DCA)", category: "Basics", plain: "Investing a fixed dollar amount on a steady schedule regardless of market mood.", example: "Buying $200 of HLAL every month buys more shares during dips." },
  { term: "CAGR & Volatility Drag", category: "Quant & Math", plain: "CAGR is your true compounded annual return. Big losses hurt more than equal gains help (Volatility Drag).", example: "-50% followed by +50% leaves you down -25%, not flat." },
  { term: "Sharpe vs. Sortino Ratio", category: "Quant & Math", plain: "Sharpe measures return per unit of total volatility (>1.0 is strong). Sortino only penalizes downside drops, not upside rallies.", example: "Prefer higher Sortino when comparing two similar-return funds." },
  { term: "Beta (Market Sensitivity)", category: "Quant & Math", plain: "Sensitivity vs. the S&P 500. Beta 1.0 = market; 0.7 = defensive; 1.4 = amplified swings.", example: "Beta 1.4 tends to fall ~14% when the S&P 500 drops 10%." },
  { term: "Correlation (-1 to +1)", category: "Quant & Math", plain: "How closely two assets move together. Low correlation cuts portfolio swings without cutting return.", example: "Mixing SPUS (stocks) with SPSK (Sukuk) and GLD (Gold) smooths drawdowns." },
  { term: "Max-Sharpe / Min-Vol / Risk Parity", category: "Quant & Math", plain: "Modern Portfolio Theory optimizers: Max-Sharpe maximizes risk-adjusted return; Min-Vol minimizes swings; Risk Parity equalizes risk contribution.", example: "Risk Parity stops one volatile stock from driving 80% of portfolio risk." },
  { term: "HHI (Concentration Index)", category: "Quant & Math", plain: "Sum of squared portfolio weights (0 to 1). Lower means better diversified.", example: "10 equal holdings = 0.10 HHI; 1 holding = 1.00 HHI." },
  { term: "Max Drawdown", category: "Quant & Math", plain: "Worst peak-to-trough percentage drop before recovering to a new high.", example: "2008 global financial crisis saw ~-55% S&P 500 drawdown." },
  { term: "Fat-Tail (Student-t) Monte Carlo", category: "Quant & Math", plain: "Simulates thousands of retirement futures with heavier crash tails than a normal bell curve.", example: "Models real-world 2008/2020 shocks that standard Gaussian math underestimates." },
  { term: "Sequence-of-Returns Risk & SWR", category: "Quant & Math", plain: "A crash right as you retire permanently hurts withdrawals. Safe Withdrawal Rate (SWR, ~3.5%–4%) is the sustainable draw.", example: "Stress-test retirement in Monte Carlo before retiring." },
  { term: "P/E Ratio & EPS", category: "Valuation", plain: "EPS = profit per share; P/E = Price ÷ EPS (dollars paid per $1 of annual profit).", example: "$100 stock earning $5/share = 20x P/E." },
  { term: "2-Stage DCF & Margin of Safety", category: "Valuation", plain: "Discounts future cash flows + Terminal Value to estimate fair value. Margin of Safety is your discount below fair value.", example: "Fair value $120 vs. $100 price = +16.7% Margin of Safety." },
  { term: "Reverse DCF", category: "Valuation", plain: "Solves backward from today's price to show what annual growth rate the market is already expecting.", example: "If Reverse DCF implies 25%/yr growth, any slowdown could hit the stock." },
  { term: "CAPM Discount Rate", category: "Valuation", plain: "Required return = Risk-Free Rate (10Y Treasury) + Beta × Equity Risk Premium.", example: "4.2% Rf + 1.1 × 5.5% = 10.25% discount rate." },
  { term: "2D DCF Sensitivity Matrix", category: "Valuation", plain: "Grid showing how fair value changes across combinations of growth and interest/discount rates.", example: "Reveals how vulnerable a growth stock is to +1% higher interest rates." },
  { term: "GBM Price Cones (P10/P50/P90)", category: "Valuation", plain: "Simulated probable price ranges: P10 (bearish), P50 (median), P90 (bullish).", example: "Wide cones signal high single-stock volatility." },
  { term: "SMA 50/200 & 14-Day RSI", category: "Valuation", plain: "Moving averages show trend (50D > 200D = Golden Cross); RSI measures momentum (>70 overbought, <30 oversold).", example: "Avoid chasing stocks when RSI is above 75." },
  { term: "5-Pillar Visual Snowflake (Stock & Portfolio)", category: "Valuation", plain: "Simply Wall St-style 5-axis radar scoring Value, Future, Past, Health, and Dividend (0–6 checks each = 30 total), available per stock and weighted across your entire portfolio.", example: "A 24/30 emerald Snowflake signals strong fundamentals, profitability, and balance sheet health." },
  { term: "MACD, Bollinger Bands (%B) & Volume Spike", category: "Valuation", plain: "Pro technicals: MACD (12,26,9) tracks trend momentum, Bollinger Bands (20D ±2σ) show stretched vs. oversold price extremes, and Volume Spike compares today's volume to the 20D average.", example: "Volume Spike ≥ 1.5x with a Bullish MACD crossover signals institutional accumulation." },
  { term: "Put/Call Ratio & Max Pain (Read-Only Sentiment)", category: "Sentiment", plain: "Read-only options market gauge: Put/Call Volume/OI shows whether traders are hedging (puts > 1.0) or bullish (calls < 0.7), while Max Pain is the strike where most options expire worthless.", example: "Used strictly as a read-only sentiment indicator (like VIX); options trading remains blocked by the Halal Gate." },
  { term: "Insider Trading (SEC Form 4) & Ownership", category: "Valuation", plain: "Shows who owns the company (Institutions vs. Insiders vs. Retail) and recent open-market C-suite buys vs. sells reported on SEC Form 4.", example: "Open-market CEO/CFO buying is a strong conviction signal; heavy cluster selling can be a caution flag." },
  { term: "5-Factor Fear & Greed Gauge", category: "Sentiment", plain: "0–100 market mood score blending VIX, S&P momentum, HYG/IEF credit, SPY/TLT rotation, and QQQ/XLP leadership.", example: "Extreme Fear (<=25) often offers better long-term entry points." },
  { term: "VIX (Volatility Index)", category: "Sentiment", plain: "Wall Street's fear gauge: <15 Calm, 15–22 Normal, 22–30 Elevated, 30+ Stress.", example: "High VIX means wider daily swings — use Limit Orders." },
  { term: "10Y Treasury (^TNX)", category: "Sentiment", plain: "Baseline US 10-year yield used as Risk-Free Rate (Rf) in DCF and Sharpe models.", example: "Higher ^TNX raises discount rates and pressures high-P/E stocks." },
  { term: "Riba, Gharar & Maysir", category: "Halal & Fiqh", plain: "Islamic prohibitions: Riba (interest), Gharar (excessive uncertainty like options), Maysir (gambling).", example: "Excludes banks, bonds, margin borrowing, options, and casinos." },
  { term: "AAOIFI Standard 21/59", category: "Halal & Fiqh", plain: "Debt < 30% of market cap, interest deposits < 30%, impure revenue < 5%, permissible business.", example: "InvestAdvisor's default Shariah screening standard." },
  { term: "Sukuk (e.g., SPSK)", category: "Halal & Fiqh", plain: "Asset-backed Shariah income certificates replacing conventional interest bonds.", example: "Provides steady Halal income and lowers portfolio volatility." },
  { term: "Dividend Purification", category: "Halal & Fiqh", plain: "Donating the tiny impure interest % (<5%) of a compliant stock's dividends to charity — separate from Zakat.", example: "1% impure revenue × $100 dividend = $1.00 donated." },
  { term: "Zakat, Nisab & Hawl", category: "Halal & Fiqh", plain: "2.5% annual charity on zakatable wealth held 1 lunar year (Hawl) above Nisab (85g Gold / 595g Silver).", example: "Long-term investors use ~30% liquid asset proxy; active traders use 100%." },
  { term: "Compliance Drift", category: "Halal & Fiqh", plain: "When a Halal stock later fails quarterly ratios due to new debt or falling market cap. Scholars allow an orderly divestment window.", example: "Halal Gate blocks new BUYs while always permitting SELLs." },
  { term: "Short-Term vs. Long-Term Cap Gains", category: "Tax", plain: "Sold <= 1 year = ordinary income tax; held > 1 year = lower 0%/15%/20% long-term rate.", example: "Waiting past day 365 can meaningfully cut taxes." },
  { term: "Qualified vs. Ordinary Dividends", category: "Tax", plain: "US equity dividends held >60 days usually get lower tax rates; Sukuk/REIT payouts are often ordinary income.", example: "Hold SPSK in a Roth IRA when possible to shelter monthly payouts." },
  { term: "Tax-Loss Harvesting & Wash-Sale", category: "Tax", plain: "Sell losing Taxable lots to offset taxes; IRS forbids rebuying the identical security within 30 days.", example: "Swap SPUS ↔ HLAL to stay invested in Halal US stocks safely." },
  { term: "Limit vs. Market Order & Spread", category: "Trading", plain: "Bid-Ask spread is the gap between buyer and seller prices. Limit orders cap your exact price and avoid slippage.", example: "Always use Limit Orders near 9:30 AM ET open or in extended hours." },
  { term: "T+1 Settlement & GFV", category: "Trading", plain: "Sales settle in 1 business day. Rapidly selling shares bought with unsettled cash triggers a Good Faith Violation (GFV).", example: "Monday sell → Tuesday settled cash." },
  { term: "HITL, Paper Dry-Run & WebLLM", category: "Trading", plain: "On-device WebLLM proposes ideas only; deterministic Risk Policy + Halal Gate + your Approve click control every order. Defaults to Paper Dry-Run.", example: "Zero Robinhood tokens are ever stored on Cloudflare." },
];

export function GuideTab({ onNavigateTab }: GuideTabProps) {
  const [section, setSection] = useState<SectionId>("all");
  const [glossaryCategory, setGlossaryCategory] = useState<GlossaryCategory>("All");
  const [glossaryQuery, setGlossaryQuery] = useState("");

  const show = (id: SectionId) => section === "all" || section === id;

  const filteredGlossary = useMemo(() => {
    const q = glossaryQuery.trim().toLowerCase();
    return GLOSSARY.filter((g) => {
      if (glossaryCategory !== "All" && g.category !== glossaryCategory) return false;
      if (!q) return true;
      return (
        g.term.toLowerCase().includes(q) ||
        g.plain.toLowerCase().includes(q) ||
        g.example.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q)
      );
    });
  }, [glossaryQuery, glossaryCategory]);

  const jumpBtn = (tabId: string, label: string) =>
    onNavigateTab ? (
      <button
        type="button"
        onClick={() => onNavigateTab(tabId)}
        className="mt-3 inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
      >
        {label} <ArrowRight className="h-3.5 w-3.5" />
      </button>
    ) : null;

  return (
    <div className="space-y-5">
      {/* Master Header & Chapter Filter */}
      <div className="print-card rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/35 via-slate-900 to-slate-950 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-emerald-400" />
              <h2 className="text-base font-bold text-white">
                Complete Halal &amp; Quantitative Investing Master Guide
              </h2>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
              A one-stop plain-English handbook covering stocks &amp; dividend nuances, quantitative
              portfolio &amp; valuation models, live Fear &amp; Greed sentiment, all 5 Shariah
              standards, Zakat &amp; purification, US taxes, and safe WebLLM + Robinhood sync.
            </p>
          </div>
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-200">
            Educational Guide — Not Regulated Financial / Tax / Legal Advice
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5 text-xs">
          {(
            [
              ["all", "All Chapters"],
              ["basics", "1. Stocks & Nuances"],
              ["quant", "2. Quant Models"],
              ["sentiment", "3. Fear, Greed & VIX"],
              ["halal", "4. Halal & Zakat"],
              ["tax", "5. US Taxes"],
              ["trading", "6. Robinhood & WebLLM"],
              ["glossary", `7. Glossary (${GLOSSARY.length})`],
            ] as [SectionId, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`rounded-full px-3 py-1 font-medium transition ${
                section === id
                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                  : "bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Chapter 1: Stock Market, Dividends & Trading Nuances */}
      {show("basics") && (
        <section className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2 text-sky-400">
            <TrendingUp className="h-4 w-4" />
            <h3 className="text-sm font-bold text-white">
              1. Stock Market, Dividends &amp; Real-World Investing Nuances
            </h3>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 text-xs leading-relaxed text-slate-300 md:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <strong className="text-white">Stocks vs. ETFs &amp; Fee Drag</strong>
              <p className="mt-1">
                Individual stocks carry single-company risk; Shariah ETFs (<code>SPUS</code>,{" "}
                <code>HLAL</code>) diversify across 200+ vetted companies. Watch{" "}
                <strong>Expense Ratios</strong> (~0.45%–0.50% is normal for Shariah ETFs; avoid 1%+ funds).
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <strong className="text-white">Yield Traps vs. Dividend Growth</strong>
              <p className="mt-1">
                Turn on <strong>DRIP</strong> to compound shares automatically. Beware 8%–10%{" "}
                <em>yield traps</em> (often distressed companies about to cut payouts); steady 1.5%–3.5% dividend growers usually outperform.
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <strong className="text-white">Spreads, Limit Orders, T+1 &amp; GFV</strong>
              <p className="mt-1">
                Always prefer <strong>Limit Orders</strong> to avoid wide bid-ask spreads near market open or in extended hours. Remember <strong>T+1 settlement</strong> to avoid Good Faith Violations (GFV) in cash accounts.
              </p>
            </div>
          </div>
          {jumpBtn("screener", "Open ETF / Stock Screener")}
        </section>
      )}

      {/* Chapter 2: Quantitative Methodologies */}
      {show("quant") && (
        <section className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2 text-emerald-400">
            <Activity className="h-4 w-4" />
            <h3 className="text-sm font-bold text-white">
              2. Quantitative Methodologies Used Under the Hood
            </h3>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 text-xs leading-relaxed text-slate-300 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-1.5">
              <strong className="text-white">Portfolio Optimization (MPT) &amp; Risk Math</strong>
              <ul className="list-disc space-y-1 pl-4">
                <li><strong>Max-Sharpe / Min-Vol / Risk Parity:</strong> Balances return vs. volatility using live correlations so one volatile stock doesn&apos;t dominate risk.</li>
                <li><strong>Sharpe vs. Sortino:</strong> Sortino improves on Sharpe by only penalizing <em>downside</em> drops.</li>
                <li><strong>HHI &amp; Volatility Drag:</strong> Keep HHI &lt; 0.20; remember a -50% crash takes +100% just to break even.</li>
              </ul>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-1.5">
              <strong className="text-white">Valuation, Technicals &amp; Fat-Tail Retirement Science</strong>
              <ul className="list-disc space-y-1 pl-4">
                <li><strong>2-Stage DCF, Reverse DCF &amp; CAPM:</strong> Estimates fair value, Margin of Safety, and market-implied growth; stress-tested in the <strong>2D DCF Sensitivity Matrix</strong>.</li>
                <li><strong>GBM Cones, SMA 50/200 &amp; RSI:</strong> Probability bands plus trend/momentum checks.</li>
                <li><strong>Student-t Monte Carlo &amp; Sequence Risk:</strong> Fat-tail crash modeling tests retirement survival and Safe Withdrawal Rate (SWR) against 2008/2020-style shocks.</li>
              </ul>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {jumpBtn("portfolio", "Open Portfolio & Optimizer")}
            {jumpBtn("stockgrowth", "Open Stock Growth")}
            {jumpBtn("montecarlo", "Open Monte Carlo")}
          </div>
        </section>
      )}

      {/* Chapter 3: Fear & Greed, VIX & Sensitivity */}
      {show("sentiment") && (
        <section className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2 text-amber-400">
            <Gauge className="h-4 w-4" />
            <h3 className="text-sm font-bold text-white">
              3. Live Fear &amp; Greed Gauge (0–100), VIX &amp; Rate Sensitivity
            </h3>
          </div>
          <div className="mt-3 grid grid-cols-1 gap-3 text-xs leading-relaxed text-slate-300 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <strong className="text-white">5 Live Signals in the Top Macro Bar</strong>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4">
                <li><strong>VIX Volatility:</strong> &lt;15 Calm, 15–22 Normal, 22–30 Elevated, 30+ Stress.</li>
                <li><strong>S&amp;P 500 Momentum:</strong> Current level vs. 125-day moving average.</li>
                <li><strong>Credit Appetite (<code>HYG/IEF</code>):</strong> High-yield vs. Treasury demand.</li>
                <li><strong>Safe-Haven Rotation (<code>SPY/TLT</code>):</strong> Stocks vs. long-term Treasuries.</li>
                <li><strong>Risk-On Leadership (<code>QQQ/XLP</code>):</strong> Tech vs. consumer staples.</li>
              </ol>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 space-y-1.5">
              <strong className="text-white">How to Act on Market Mood &amp; 10Y Treasury (<code>^TNX</code>)</strong>
              <p>
                <strong>Extreme Fear (&le;25)</strong> often signals panic selling and better long-term entry prices for DCA into Halal ETFs. <strong>Extreme Greed (&ge;75)</strong> warns against FOMO — rebalance winners and stick to Limit Orders.
              </p>
              <p className="text-slate-400">
                Use <strong>1-click Rf Sync</strong> on the Macro Bar to update DCF &amp; Sharpe models to the live 10-Year Treasury yield.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Chapter 4: Complete Islamic Finance & Shariah Masterclass */}
      {show("halal") && (
        <section className="print-card space-y-4 rounded-xl border border-emerald-500/30 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2 text-emerald-400">
            <Coins className="h-4 w-4" />
            <h3 className="text-sm font-bold text-white">
              4. Islamic Finance, All 5 Shariah Standards, Purification &amp; Zakat
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-3 text-xs leading-relaxed text-slate-300 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <strong className="text-white">Core Rules (Riba, Gharar, Maysir)</strong>
              <p className="mt-1">
                Excludes interest-based banking/insurance, alcohol, tobacco, pork, casinos, adult media, weapons, options, margin loans, and short-selling. Incidental impure revenue must stay <strong>&lt; 5%</strong>.
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <strong className="text-white">Compliance Drift Protocol</strong>
              <p className="mt-1">
                If a stock you hold later breaches debt/cash ratios, scholars allow an orderly grace period to divest and purify any impure dividend. Our <strong>Halal Pre-Trade Gate</strong> blocks new <code>BUY</code>s while always allowing <code>SELL</code>s.
              </p>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <p className="mb-2 text-xs font-semibold text-white">
              Side-by-Side Comparison of All 5 Global Shariah Standards
            </p>
            <table className="w-full text-left text-[11px]">
              <thead className="border-b border-slate-800 uppercase text-slate-400">
                <tr>
                  <th className="py-1.5 pr-3">Standard</th>
                  <th className="py-1.5 pr-3">Denominator</th>
                  <th className="py-1.5 pr-3">Max Debt</th>
                  <th className="py-1.5 pr-3">Max Cash</th>
                  <th className="py-1.5 pr-3">Receivables</th>
                  <th className="py-1.5 pr-3">Impure</th>
                  <th className="py-1.5">Key Nuance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-300">
                {SHARIAH_STANDARDS_TABLE.map((row) => (
                  <tr key={row.std}>
                    <td className="py-1.5 pr-3 font-semibold text-emerald-300">{row.std}</td>
                    <td className="py-1.5 pr-3">{row.denom}</td>
                    <td className="py-1.5 pr-3">{row.debt}</td>
                    <td className="py-1.5 pr-3">{row.cash}</td>
                    <td className="py-1.5 pr-3">{row.recv}</td>
                    <td className="py-1.5 pr-3">{row.impure}</td>
                    <td className="py-1.5 text-slate-400">{row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-3 text-xs leading-relaxed text-slate-300 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <strong className="text-white">Halal Alternatives Map</strong>
              <ul className="mt-1.5 space-y-1 text-[11px]">
                {HALAL_ALTERNATIVES_MAP.map((r) => (
                  <li key={r.conventional}>
                    <span className="text-slate-400">{r.conventional}</span> →{" "}
                    <strong className="text-emerald-300">{r.halal}</strong>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5">
              <strong className="text-white">Zakat, Retirement Accounts &amp; Purification</strong>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]">
                <li><strong>Nisab &amp; Hawl:</strong> 2.5% after 1 lunar year above 85g Gold / 595g Silver.</li>
                <li><strong>Method:</strong> Active Trader = 100% market value; Long-Term Investor = ~30% liquid asset proxy.</li>
                <li><strong>401(k)/IRA/Roth:</strong> Scholarly views vary (accessible net of tax/penalty vs. upon withdrawal).</li>
                <li><strong>Purification &ne; Zakat:</strong> Donate impure dividend % separately without reward intention.</li>
              </ul>
            </div>
          </div>
          {jumpBtn("shariah", "Open Shariah & Halal Hub")}
        </section>
      )}

      {/* Chapter 5: US Taxes */}
      {show("tax") && (
        <section className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2 text-amber-400">
            <Receipt className="h-4 w-4" />
            <h3 className="text-sm font-bold text-white">5. US Investment Taxes &amp; Account Buckets</h3>
          </div>
          <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-slate-300">
            <li><strong>Taxable vs. IRA/401(k)/Roth:</strong> Selling in retirement accounts triggers no immediate tax; hold monthly-income Sukuk (<code>SPSK</code>) in Roth/IRA when possible.</li>
            <li><strong>Hold &gt; 365 Days &amp; Qualified Dividends:</strong> Unlocks lower Long-Term Capital Gains (0%/15%/20%) and qualified dividend rates (held &gt;60 days around ex-dividend).</li>
            <li><strong>Halal Tax-Loss Harvesting &amp; 30-Day Wash Sale:</strong> Harvest losses in Taxable accounts and swap <code>SPUS</code> &harr; <code>HLAL</code> so you stay invested without violating the 30-day IRS rule.</li>
          </ul>
          {jumpBtn("tax", "Open Tax & Zakat Tab")}
        </section>
      )}

      {/* Chapter 6: Robinhood Sync & WebLLM */}
      {show("trading") && (
        <section className="print-card rounded-xl border border-purple-500/30 bg-slate-900/80 p-5">
          <div className="flex items-center gap-2 text-purple-300">
            <ShieldCheck className="h-4 w-4" />
            <h3 className="text-sm font-bold text-white">
              6. How to Set Up Robinhood Sync &amp; Safe AI (WebLLM) Trading
            </h3>
          </div>
          <div className="mt-2.5 grid grid-cols-1 gap-3 text-xs text-slate-300 md:grid-cols-3">
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <p className="font-semibold text-white">Step 1: Connect &amp; Sync (Read-Only)</p>
              <p className="mt-1 text-slate-400">
                In <strong>Robinhood Trading</strong>, click <em>Connect Robinhood Account</em> → sign in. When the browser shows <em>&ldquo;This site can&apos;t be reached&rdquo;</em> at <code>localhost:3001</code>, <strong>that&apos;s normal!</strong> Copy the full address-bar URL, paste it back, and click <strong>Sync Portfolio</strong>.
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <p className="font-semibold text-white">Step 2: Browser Vault &amp; Paper Dry-Run</p>
              <p className="mt-1 text-slate-400">
                Your token is encrypted <strong>only in your own browser</strong> (AES-GCM + a new local passphrase — never reuse your Robinhood password). Zero tokens touch Cloudflare. Orders default to <strong>Paper Dry-Run</strong>.
              </p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <p className="font-semibold text-white">Step 3: Human-in-the-Loop Execution</p>
              <p className="mt-1 text-slate-400">
                WebLLM can <strong>never</strong> place trades on its own. Live buys only target your dedicated Robinhood <strong>Agentic Trading Account</strong> after you click Approve. Prefer no broker link? Upload a CSV in Portfolio instead.
              </p>
            </div>
          </div>
          <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-[11px] text-slate-400">
            <strong className="text-slate-200">Quick Tools &amp; Multi-Brokerage Import:</strong>{" "}
            (1) Tap <strong>All (10)</strong> on the left of the tab bar to view every tool in a 2-column grid.{" "}
            (2) Tap <strong>✨ Halal Wizard</strong> in the top bar to generate a 100% Shariah-compliant starter portfolio in 30 seconds.{" "}
            (3) Import CSVs from <strong>Fidelity, Vanguard, Charles Schwab (including Alight SDBA/PCRA), Robinhood, E*TRADE, M1 Finance, Interactive Brokers, or Alight 401(k)</strong> in the Portfolio tab.{" "}
            (4) Inside <strong>Shariah &amp; Halal → Dividend Calendar, Overlap &amp; Ledger</strong>, inspect monthly dividend payouts, 10-year DRIP snowball, hidden ETF tech overlap, 90-day compliance drift timers, and log charity purification.{" "}
            (5) In <strong>Robinhood Trading</strong>, you can also switch to <strong>Alpaca (Free Paper / Live)</strong> — sign up free at <code>app.alpaca.markets</code> with email only ($100k virtual paper funds, no SSN/bank needed), generate a Paper API Key, and test real paper orders through our Halal Gate &amp; Risk Policy! Also track <strong>30-Day Wash-Sale Countdowns</strong> and stage 1-click <strong>WebLLM Proposal Cards</strong>.
          </div>
          <div className="mt-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-[11px] text-slate-400">
            <strong className="text-slate-200">Robinhood Sync Troubleshooting:</strong> (1) On mobile, tap the address bar on the <code>localhost:3001</code> page → Copy → switch back to InvestAdvisor → Paste. (2) If you see <em>state mismatch</em> or <em>expired</em>, click <strong>Cancel / Restart</strong>. (3) Sell flagged stocks in your regular Individual account inside the Robinhood app; live orders here only use the Agentic Trading Account.
          </div>
          <div className="flex flex-wrap gap-2">
            {jumpBtn("advisor", "Open Local AI (WebLLM)")}
            {jumpBtn("trading", "Open Robinhood Trading")}
          </div>
        </section>
      )}

      {/* Chapter 7: Searchable & Filterable Glossary */}
      {show("glossary") && (
        <section className="print-card space-y-3 rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-bold text-white">
                7. Searchable Plain-English Glossary ({filteredGlossary.length}/{GLOSSARY.length} Terms)
              </h3>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                value={glossaryQuery}
                onChange={(e) => setGlossaryQuery(e.target.value)}
                placeholder="Filter terms (e.g. Sortino, Sukuk, GFV, CAPM)..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-white placeholder-slate-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                "All",
                "Basics",
                "Quant & Math",
                "Valuation",
                "Sentiment",
                "Halal & Fiqh",
                "Tax",
                "Trading",
              ] as GlossaryCategory[]
            ).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setGlossaryCategory(cat)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  glossaryCategory === cat
                    ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                    : "bg-slate-800/80 text-slate-400 hover:text-white"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {filteredGlossary.map((item) => (
              <div
                key={item.term}
                className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-white">{item.term}</strong>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                    {item.category}
                  </span>
                </div>
                <p className="mt-1 text-slate-300">{item.plain}</p>
                <p className="mt-1 text-[11px] text-emerald-300/90">
                  <strong>Example:</strong> {item.example}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
