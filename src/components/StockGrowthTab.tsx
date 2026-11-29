import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowUpRight, Bot, GitCompare, Newspaper, Plus, RefreshCw, SlidersHorizontal, X } from "lucide-react";
import { analyzeStockGrowth } from "@/lib/finance/stockGrowth";
import { analyzeNewsSentiment, evaluateContrarianSignal } from "@/lib/finance/sentiment";
import { fetchLiveQuote, fetchLiveQuotesBatch, type LiveQuote } from "@/lib/market/liveMarket";
import { buildHalalScreenerHandoffPayload, createHandoffUrl } from "@/lib/hub/hubAdapter";
import { TickerSearchInput } from "@/components/TickerSearchInput";
import { StockIntelPanel } from "@/components/StockIntelPanel";
import { fmtCurrency, fmtPct } from "@/lib/format";
import type { StockGrowthResult } from "@/types/finance";

const QUICK_TICKERS = [
  "NVDA",
  "MSFT",
  "AAPL",
  "AMZN",
  "GOOGL",
  "AVGO",
  "BRK-B",
  "JPM",
  "JNJ",
  "VOO",
  "SPUS",
  "HLAL",
];

interface StockGrowthTabProps {
  initialTicker: string;
  riskFreeRate?: number;
  marketFearGreed?: number | null;
  onResultChange?: (res: StockGrowthResult) => void;
  onAskWebLLMRealityCheck?: (prompt: string) => void;
}

export function StockGrowthTab({
  initialTicker,
  riskFreeRate = 0.042,
  marketFearGreed = null,
  onResultChange,
  onAskWebLLMRealityCheck,
}: StockGrowthTabProps) {
  const [ticker, setTicker] = useState(initialTicker || "MSFT");
  const [horizonYears, setHorizonYears] = useState(5);
  const [initialInvestment, setInitialInvestment] = useState(10000);
  const [reinvestDividends, setReinvestDividends] = useState(true);
  const [bearRate, setBearRate] = useState<string>("");
  const [baseRate, setBaseRate] = useState<string>("");
  const [bullRate, setBullRate] = useState<string>("");
  const [discountRate, setDiscountRate] = useState(10.0);
  const [terminalGrowth, setTerminalGrowth] = useState(3.0);
  const [liveQuote, setLiveQuote] = useState<LiveQuote | null>(null);
  const [fetchingLive, setFetchingLive] = useState(false);
  const [compareTickers, setCompareTickers] = useState<string[]>(["MSFT", "NVDA", "SPUS", "VOO"]);
  const [compareQuotes, setCompareQuotes] = useState<Record<string, LiveQuote>>({});

  useEffect(() => {
    let mounted = true;
    fetchLiveQuotesBatch(compareTickers).then((qMap) => {
      if (mounted) setCompareQuotes(qMap);
    });
    return () => {
      mounted = false;
    };
  }, [compareTickers]);

  const compareRows = useMemo(
    () =>
      compareTickers.map((tk) => {
        const q = compareQuotes[tk];
        const res = analyzeStockGrowth({
          ticker: tk,
          horizonYears,
          initialInvestment,
          discountRate: discountRate / 100,
          terminalGrowthRate: terminalGrowth / 100,
          reinvestDividends,
          numSimulations: 600,
          seed: 42,
          customPrice: q?.price ?? null,
          customPe: q?.peRatio ?? null,
          customVolatility: q?.volatility ?? null,
          customHistCagr: q?.histCagr ?? null,
          customDividendYield: q?.dividendYield ?? null,
          customBeta: q?.beta ?? null,
          customName: q?.name ?? null,
          customSector: q?.sector ?? null,
          riskFreeRate,
        });
        return { res, isLive: Boolean(q) };
      }),
    [compareTickers, compareQuotes, horizonYears, initialInvestment, discountRate, terminalGrowth, reinvestDividends, riskFreeRate]
  );

  const addCurrentToCompare = () => {
    const clean = ticker.trim().toUpperCase();
    if (!clean || compareTickers.includes(clean)) return;
    setCompareTickers((prev) => [...prev.slice(-3), clean]);
  };

  const loadLiveQuote = async (sym: string, forceRefresh = false) => {
    const clean = sym.trim().toUpperCase();
    if (!clean) return;
    setFetchingLive(true);
    const q = await fetchLiveQuote(clean, { forceRefresh });
    setLiveQuote(q);
    setFetchingLive(false);
  };

  useEffect(() => {
    if (initialTicker && initialTicker !== ticker) {
      setTicker(initialTicker);
      setBearRate("");
      setBaseRate("");
      setBullRate("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTicker]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadLiveQuote(ticker);
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker]);

  const activeLive =
    liveQuote && liveQuote.ticker === ticker.trim().toUpperCase() ? liveQuote : null;

  const result = useMemo(
    () =>
      analyzeStockGrowth({
        ticker,
        horizonYears,
        initialInvestment,
        bearGrowthRate: bearRate !== "" ? Number(bearRate) / 100 : null,
        baseGrowthRate: baseRate !== "" ? Number(baseRate) / 100 : null,
        bullGrowthRate: bullRate !== "" ? Number(bullRate) / 100 : null,
        discountRate: discountRate / 100,
        terminalGrowthRate: terminalGrowth / 100,
        reinvestDividends,
        numSimulations: 1500,
        seed: 42,
        customPrice: activeLive?.price ?? null,
        customPe: activeLive?.peRatio ?? null,
        customVolatility: activeLive?.volatility ?? null,
        customHistCagr: activeLive?.histCagr ?? null,
        customDividendYield: activeLive?.dividendYield ?? null,
        customBeta: activeLive?.beta ?? null,
        customName: activeLive?.name ?? null,
        customSector: activeLive?.sector ?? null,
        dataSourceLabel: activeLive?.dataSource ?? null,
        riskFreeRate,
      }),
    [
      ticker,
      horizonYears,
      initialInvestment,
      bearRate,
      baseRate,
      bullRate,
      discountRate,
      terminalGrowth,
      reinvestDividends,
      activeLive,
      riskFreeRate,
    ]
  );

  useEffect(() => {
    onResultChange?.(result);
  }, [result, onResultChange]);

  const selectTicker = (t: string) => {
    setTicker(t);
    setBearRate("");
    setBaseRate("");
    setBullRate("");
  };

  const halalHref = createHandoffUrl(
    "halal-screener",
    buildHalalScreenerHandoffPayload([result.ticker])
  );

  const newsSentiment = useMemo(
    () => analyzeNewsSentiment(activeLive?.news ?? []),
    [activeLive?.news]
  );

  const contrarian = useMemo(
    () =>
      evaluateContrarianSignal({
        marketFearGreed,
        newsScore: newsSentiment.score,
        marginOfSafetyPct: result.marginOfSafetyPct,
        rsi14: activeLive?.technicals?.rsi14 ?? null,
      }),
    [marketFearGreed, newsSentiment.score, result.marginOfSafetyPct, activeLive?.technicals?.rsi14]
  );

  const handleRealityCheck = () => {
    const headlineSummary = newsSentiment.items
      .slice(0, 5)
      .map((n) => `- [${n.label}] ${n.title} (${n.publisher})`)
      .join("\n");
    const prompt =
      `Reality-check recent analyst/guru news sentiment for ${result.ticker} ($${result.currentPrice}) against its fundamentals: ` +
      `DCF Intrinsic Value $${result.dcfIntrinsicValue} (Margin of Safety ${result.marginOfSafetyPct}%), ` +
      `Market-Implied Growth ${result.reverseDcfImpliedGrowthPct}%/yr, RSI14 ${activeLive?.technicals?.rsi14 ?? "N/A"}, ` +
      `Broad Market Fear & Greed ${marketFearGreed ?? "N/A"}/100. ` +
      `Are headlines overhyping or underpricing ${result.ticker}?\n\nRecent Headlines:\n${headlineSummary || "(None loaded)"}`;
    onAskWebLLMRealityCheck?.(prompt);
  };

  return (
    <div className="space-y-6">
      {/* Primary Simple Controls */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Individual Stock Growth &amp; Valuation Forecast
            </h3>
            <p className="text-xs text-slate-400">
              Combines Bear/Base/Bull EPS &amp; P/E multiple projections, 2-stage DCF intrinsic value, DRIP, and Monte Carlo price cones.
            </p>
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                activeLive
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-slate-800 text-slate-400"
              }`}
            >
              {fetchingLive
                ? "Fetching Yahoo Finance..."
                : activeLive
                ? "🟢 Yahoo Finance Live"
                : "Offline Baseline"}
            </span>
            <button
              type="button"
              onClick={() => loadLiveQuote(ticker, true)}
              disabled={fetchingLive}
              title="Refresh live Yahoo Finance quote"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 hover:border-emerald-500/40 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${fetchingLive ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <a
              href={halalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              Screen {result.ticker} in HalalScreener
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        {/* Quick ticker chips */}
        <div className="no-print mt-3 flex flex-wrap gap-1.5">
          {QUICK_TICKERS.map((qt) => (
            <button
              key={qt}
              type="button"
              onClick={() => selectTicker(qt)}
              className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                ticker === qt
                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40"
                  : "bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-white"
              }`}
            >
              {qt}
            </button>
          ))}
        </div>

        {/* 4 Essential Inputs */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="text-xs text-slate-300 lg:col-span-2">
            <span>Company Name or Ticker</span>
            <TickerSearchInput value={ticker} onSelect={selectTicker} />
          </div>
          <label className="text-xs text-slate-300">
            Horizon (1–15 Yrs)
            <input
              type="number"
              min={1}
              max={15}
              value={horizonYears}
              onChange={(e) => setHorizonYears(Math.min(Math.max(Number(e.target.value) || 5, 1), 15))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Investment ($)
            <input
              type="number"
              min={100}
              step={500}
              value={initialInvestment}
              onChange={(e) => setInitialInvestment(Math.max(Number(e.target.value) || 10000, 100))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <div className="flex items-end pb-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={reinvestDividends}
                onChange={(e) => setReinvestDividends(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 bg-slate-950 accent-emerald-500"
              />
              Reinvest Dividends (DRIP)
            </label>
          </div>
        </div>

        {/* Progressive Disclosure: Advanced Valuation Overrides */}
        <details className="no-print mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-300">
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
            Advanced Valuation Assumptions (Bear/Base/Bull EPS Growth &amp; DCF Rates)
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <label className="text-xs text-slate-400">
              Bear Growth %
              <input
                type="number"
                step="0.5"
                placeholder={`${result.scenarios[0].annualGrowthRatePct}`}
                value={bearRate}
                onChange={(e) => setBearRate(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-rose-300"
              />
            </label>
            <label className="text-xs text-slate-400">
              Base Growth %
              <input
                type="number"
                step="0.5"
                placeholder={`${result.scenarios[1].annualGrowthRatePct}`}
                value={baseRate}
                onChange={(e) => setBaseRate(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-emerald-300"
              />
            </label>
            <label className="text-xs text-slate-400">
              Bull Growth %
              <input
                type="number"
                step="0.5"
                placeholder={`${result.scenarios[2].annualGrowthRatePct}`}
                value={bullRate}
                onChange={(e) => setBullRate(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-sky-300"
              />
            </label>
            <label className="text-xs text-slate-400">
              DCF Discount %
              <input
                type="number"
                step="0.5"
                min={4}
                max={25}
                value={discountRate}
                onChange={(e) => setDiscountRate(Number(e.target.value) || 10)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Terminal Growth %
              <input
                type="number"
                step="0.25"
                min={0}
                max={6}
                value={terminalGrowth}
                onChange={(e) => setTerminalGrowth(Number(e.target.value) || 3)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-white"
              />
            </label>
          </div>
        </details>
      </div>

      {/* KPI Summary Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <p className="text-xs uppercase text-slate-400">
            {result.ticker} · {result.sector}
          </p>
          <p className="mt-1 text-2xl font-bold text-white">${result.currentPrice.toFixed(2)}</p>
          <p className="mt-1 truncate text-xs text-slate-400">
            {result.name} · P/E {result.peRatio ?? "—"} · EPS ${result.estimatedEps.toFixed(2)}
          </p>
        </div>

        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <p className="text-xs uppercase text-slate-400" title="2-stage DCF intrinsic value & Reverse DCF market-implied growth">
            DCF Value &amp; Reverse DCF (?)
          </p>
          <p className="mt-1 text-2xl font-bold text-sky-400">
            ${result.dcfIntrinsicValue.toFixed(2)}
          </p>
          <p
            className={`mt-1 text-xs font-medium ${
              result.marginOfSafetyPct >= 0 ? "text-emerald-400" : "text-amber-400"
            }`}
          >
            Margin of Safety: {fmtPct(result.marginOfSafetyPct, 1)}
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-400">
            <span>
              Mkt Implied Gr:{" "}
              <strong className="text-white">{result.reverseDcfImpliedGrowthPct.toFixed(1)}%/yr</strong>
            </span>
            <button
              type="button"
              onClick={() => setDiscountRate(result.capmDiscountRatePct)}
              title="Apply CAPM-derived discount rate (Rf + Beta * 5% ERP)"
              className="no-print text-sky-400 hover:underline"
            >
              CAPM {result.capmDiscountRatePct.toFixed(1)}%
            </button>
          </div>
        </div>

        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <p className="text-xs uppercase text-slate-400">5Y Hist. CAGR / Volatility</p>
          <p className="mt-1 text-2xl font-semibold text-white">
            {fmtPct(result.historicalCagrPct, 1)}{" "}
            <span className="text-sm font-normal text-slate-400">
              / {result.annualizedVolatilityPct.toFixed(1)}%
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Beta {result.beta.toFixed(2)} · Div Yield {result.dividendYieldPct.toFixed(2)}%
          </p>
        </div>

        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <p className="text-xs uppercase text-slate-400">{horizonYears}Y Monte Carlo Odds</p>
          <p className="mt-1 text-2xl font-bold text-emerald-400">
            {result.probPositiveReturnPct.toFixed(0)}%{" "}
            <span className="text-xs font-normal text-slate-400">positive</span>
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Prob. of 2x ({horizonYears}Y):{" "}
            <strong className="text-white">{result.probDoublePct.toFixed(0)}%</strong>
          </p>
        </div>
      </div>

      {/* Live Technical Trend Strip (50D/200D SMA, 14D RSI, MACD, Bollinger, Volume Spike + Earnings/SEC Links) */}
      {activeLive?.technicals && (
        <div className="print-card space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div>
              <p className="text-[11px] uppercase text-slate-400">Trend Regime</p>
              <p
                className={`mt-0.5 font-semibold ${
                  activeLive.technicals.trendSignal.includes("Bullish")
                    ? "text-emerald-400"
                    : activeLive.technicals.trendSignal.includes("Bearish")
                    ? "text-rose-400"
                    : "text-slate-200"
                }`}
              >
                {activeLive.technicals.trendSignal}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase text-slate-400">50-Day SMA</p>
              <p className="mt-0.5 font-mono font-semibold text-white">
                {activeLive.technicals.sma50 ? `$${activeLive.technicals.sma50.toFixed(2)}` : "—"}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase text-slate-400">200-Day SMA</p>
              <p className="mt-0.5 font-mono font-semibold text-white">
                {activeLive.technicals.sma200 ? `$${activeLive.technicals.sma200.toFixed(2)}` : "—"}
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase text-slate-400">14-Day RSI</p>
              <p
                className={`mt-0.5 font-mono font-semibold ${
                  (activeLive.technicals.rsi14 ?? 50) >= 70
                    ? "text-rose-400"
                    : (activeLive.technicals.rsi14 ?? 50) <= 30
                    ? "text-emerald-400"
                    : "text-sky-300"
                }`}
              >
                {activeLive.technicals.rsi14 !== null ? activeLive.technicals.rsi14.toFixed(1) : "—"}{" "}
                <span className="font-sans text-[10px] font-normal text-slate-400">
                  {(activeLive.technicals.rsi14 ?? 50) >= 70
                    ? "(Overbought)"
                    : (activeLive.technicals.rsi14 ?? 50) <= 30
                    ? "(Oversold)"
                    : "(Neutral)"}
                </span>
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase text-slate-400">52-Week Range</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-200">
                {activeLive.technicals.low52w && activeLive.technicals.high52w
                  ? `$${activeLive.technicals.low52w.toFixed(0)} – $${activeLive.technicals.high52w.toFixed(0)}`
                  : "—"}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-slate-800/80 pt-3 sm:grid-cols-3">
            <div>
              <p className="text-[11px] uppercase text-slate-400">MACD (12, 26, 9)</p>
              <p
                className={`mt-0.5 font-mono font-semibold ${
                  (activeLive.technicals.macdHist ?? 0) > 0
                    ? "text-emerald-400"
                    : (activeLive.technicals.macdHist ?? 0) < 0
                    ? "text-rose-400"
                    : "text-slate-200"
                }`}
              >
                {activeLive.technicals.macd !== null && activeLive.technicals.macd !== undefined
                  ? `${activeLive.technicals.macd.toFixed(2)} / ${activeLive.technicals.macdSignal?.toFixed(2) ?? "—"}`
                  : "—"}{" "}
                <span className="font-sans text-[10px] font-normal text-slate-400">
                  {activeLive.technicals.macdTrend ? `(${activeLive.technicals.macdTrend})` : ""}
                </span>
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase text-slate-400">Bollinger Bands (20D ± 2σ)</p>
              <p className="mt-0.5 font-mono font-semibold text-slate-200">
                {activeLive.technicals.bbLower != null && activeLive.technicals.bbUpper != null
                  ? `$${activeLive.technicals.bbLower.toFixed(2)} – $${activeLive.technicals.bbUpper.toFixed(2)}`
                  : "—"}{" "}
                <span className="font-sans text-[10px] font-normal text-slate-400">
                  {activeLive.technicals.bbPercentB != null
                    ? `(${activeLive.technicals.bbPercentB.toFixed(0)}%B · ${activeLive.technicals.bbSignal ?? ""})`
                    : ""}
                </span>
              </p>
            </div>
            <div>
              <p className="text-[11px] uppercase text-slate-400">Volume Spike (vs 20D Avg)</p>
              <p
                className={`mt-0.5 font-mono font-semibold ${
                  (activeLive.technicals.volumeSpikeRatio ?? 1) >= 1.5
                    ? "text-amber-300"
                    : "text-slate-200"
                }`}
              >
                {activeLive.technicals.volumeSpikeRatio != null
                  ? `${activeLive.technicals.volumeSpikeRatio.toFixed(2)}x`
                  : "—"}{" "}
                <span className="font-sans text-[10px] font-normal text-slate-400">
                  {(activeLive.technicals.volumeSpikeRatio ?? 1) >= 1.5
                    ? "(High Activity)"
                    : (activeLive.technicals.volumeSpikeRatio ?? 1) <= 0.6
                    ? "(Quiet)"
                    : "(Normal)"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-2.5 text-[11px]">
            <span className="font-semibold uppercase tracking-wide text-slate-400">
              Filings & Earnings Calls:
            </span>
            <a
              href={`https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(result.ticker)}&forms=8-K`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-sky-300 hover:border-sky-500/50 hover:text-sky-200"
            >
              SEC 8-K (Earnings)
            </a>
            <a
              href={`https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(result.ticker)}&forms=10-K,10-Q`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-sky-300 hover:border-sky-500/50 hover:text-sky-200"
            >
              SEC 10-K / 10-Q
            </a>
            <a
              href={`https://stockanalysis.com/stocks/${encodeURIComponent(result.ticker.toLowerCase())}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-emerald-300 hover:border-emerald-500/50 hover:text-emerald-200"
            >
              StockAnalysis Overview
            </a>
            <a
              href={`https://www.google.com/search?q=${encodeURIComponent(`${result.ticker} earnings call transcript`)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-md border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-amber-300 hover:border-amber-500/50 hover:text-amber-200"
            >
              Earnings Call Transcripts ↗
            </a>
          </div>
        </div>
      )}

      {/* Full StockAnalysis-Style Market Intelligence (Earnings, Put/Call Options, Analyst Targets, Fundamentals & Pro Technicals) */}
      <StockIntelPanel ticker={result.ticker} />

      {/* Bear / Base / Bull Scenario Table */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="text-sm font-semibold text-slate-200">
          {horizonYears}-Year Bear / Base / Bull Scenario Targets
        </h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-800 text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-4">Scenario</th>
                <th className="py-2 pr-4">EPS Growth / yr</th>
                <th className="py-2 pr-4">Exit P/E</th>
                <th className="py-2 pr-4">Target Price</th>
                <th className="py-2 pr-4">Implied CAGR</th>
                <th className="py-2 pr-4">Total Return</th>
                <th className="py-2">{fmtCurrency(initialInvestment)} Becomes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-200">
              {result.scenarios.map((s) => (
                <tr key={s.scenario}>
                  <td className="py-2.5 pr-4 font-semibold">
                    <span
                      className={
                        s.scenario === "Bull"
                          ? "text-sky-400"
                          : s.scenario === "Base"
                          ? "text-emerald-400"
                          : "text-rose-400"
                      }
                    >
                      {s.scenario}
                    </span>
                  </td>
                  <td className="py-2.5 pr-4">{s.annualGrowthRatePct.toFixed(1)}%</td>
                  <td className="py-2.5 pr-4">{s.exitPeMultiple.toFixed(1)}x</td>
                  <td className="py-2.5 pr-4 font-semibold text-white">
                    ${s.projectedPrice.toFixed(2)}
                  </td>
                  <td className="py-2.5 pr-4">{fmtPct(s.impliedCagrPct, 1)}</td>
                  <td
                    className={`py-2.5 pr-4 font-medium ${
                      s.totalReturnPct >= 0 ? "text-emerald-400" : "text-rose-400"
                    }`}
                  >
                    {fmtPct(s.totalReturnPct, 1)}
                  </td>
                  <td className="py-2.5 font-semibold text-white">
                    {fmtCurrency(s.projectedInvestmentValue)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-slate-200">
            Fundamental Price Trajectory (Bear / Base / Bull)
          </h3>
          <div className="mt-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={result.trajectory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="year" stroke="#94a3b8" fontSize={12} tickFormatter={(v) => `Yr ${v}`} />
                <YAxis stroke="#94a3b8" fontSize={12} tickFormatter={(v) => `$${v}`} />
                <Tooltip
                  formatter={(val: number) => `$${val.toFixed(2)}`}
                  labelFormatter={(l) => `Year ${l}`}
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                />
                <Line type="monotone" dataKey="bullPrice" stroke="#38bdf8" strokeWidth={2} name="Bull" />
                <Line type="monotone" dataKey="basePrice" stroke="#10b981" strokeWidth={2.5} name="Base" />
                <Line type="monotone" dataKey="bearPrice" stroke="#f43f5e" strokeWidth={2} name="Bear" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-slate-200">
            Monte Carlo Price Cone (P10 / P50 / P90)
          </h3>
          <div className="mt-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={result.trajectory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="year" stroke="#94a3b8" fontSize={12} tickFormatter={(v) => `Yr ${v}`} />
                <YAxis stroke="#94a3b8" fontSize={12} tickFormatter={(v) => `$${v}`} />
                <Tooltip
                  formatter={(val: number) => `$${val.toFixed(2)}`}
                  labelFormatter={(l) => `Year ${l}`}
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                />
                <Area type="monotone" dataKey="mcP90" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.12} name="90th Pct" />
                <Area type="monotone" dataKey="mcP50" stroke="#10b981" strokeWidth={2.5} fill="#10b981" fillOpacity={0.18} name="Median (P50)" />
                <Area type="monotone" dataKey="mcP10" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.1} name="10th Pct" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* News & Guru Sentiment Pulse + Contrarian Hype Filter */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
              <Newspaper className="h-4 w-4 text-sky-400" />
              News &amp; Guru Sentiment Pulse ({result.ticker})
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">{contrarian.explanation}</p>
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                contrarian.tone === "caution"
                  ? "bg-rose-500/15 text-rose-300"
                  : contrarian.tone === "opportunity"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : contrarian.tone === "aligned"
                  ? "bg-sky-500/15 text-sky-300"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              {contrarian.badge}
            </span>
            {onAskWebLLMRealityCheck && (
              <button
                type="button"
                onClick={handleRealityCheck}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-600/30"
              >
                <Bot className="h-3.5 w-3.5" /> WebLLM Reality-Check →
              </button>
            )}
          </div>
        </div>

        {newsSentiment.items.length > 0 ? (
          <>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span>
                Headline Score:{" "}
                <strong
                  className={
                    newsSentiment.label === "Bullish"
                      ? "text-emerald-400"
                      : newsSentiment.label === "Bearish"
                      ? "text-rose-400"
                      : "text-slate-200"
                  }
                >
                  {newsSentiment.score >= 0 ? `+${newsSentiment.score}` : newsSentiment.score} (
                  {newsSentiment.label})
                </strong>
              </span>
              <span className="text-emerald-400">{newsSentiment.bullishCount} Bullish</span>
              <span className="text-slate-400">{newsSentiment.neutralCount} Neutral</span>
              <span className="text-rose-400">{newsSentiment.bearishCount} Bearish</span>
            </div>
            <div className="mt-3 divide-y divide-slate-800/70">
              {newsSentiment.items.slice(0, 6).map((item, i) => (
                <div key={`${item.title}-${i}`} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <a
                    href={item.link || "#"}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="line-clamp-1 font-medium text-slate-200 hover:text-sky-300"
                  >
                    {item.title}
                  </a>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="hidden text-[11px] text-slate-500 sm:inline">
                      {item.publisher}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        item.label === "Bullish"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : item.label === "Bearish"
                          ? "bg-rose-500/15 text-rose-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {item.label}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="mt-3 text-xs text-slate-500">
            Live headlines will appear here when connected to Yahoo Finance Edge.
          </p>
        )}
      </div>

      {/* Side-by-Side Stock Comparison Table */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
              <GitCompare className="h-4 w-4 text-emerald-400" />
              Side-by-Side Stock Comparison ({horizonYears}Y Horizon)
            </h3>
            <p className="text-xs text-slate-400">
              Compare up to 4 stocks or ETFs on Reverse DCF implied growth, valuation, risk, and projected targets.
            </p>
          </div>
          <button
            type="button"
            onClick={addCurrentToCompare}
            disabled={compareTickers.includes(ticker.trim().toUpperCase())}
            className="no-print inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" /> Add {ticker} to Compare
          </button>
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-3">Ticker</th>
                <th className="py-2 pr-3">Price</th>
                <th className="py-2 pr-3">DCF Fair Val</th>
                <th className="py-2 pr-3">Margin of Safety</th>
                <th className="py-2 pr-3">Mkt Implied Gr</th>
                <th className="py-2 pr-3">5Y Base Target</th>
                <th className="py-2 pr-3">Vol / Beta</th>
                <th className="py-2 pr-3">Odds 2x</th>
                <th className="no-print py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-200">
              {compareRows.map(({ res, isLive }) => {
                const base = res.scenarios[1];
                return (
                  <tr key={res.ticker} className="hover:bg-slate-800/30">
                    <td className="py-2 pr-3">
                      <button
                        type="button"
                        onClick={() => selectTicker(res.ticker)}
                        className="font-bold text-white hover:text-emerald-300"
                      >
                        {res.ticker} {isLive ? "🟢" : ""}
                      </button>
                    </td>
                    <td className="py-2 pr-3 font-mono">${res.currentPrice.toFixed(2)}</td>
                    <td className="py-2 pr-3 font-mono text-sky-400">
                      ${res.dcfIntrinsicValue.toFixed(2)}
                    </td>
                    <td
                      className={`py-2 pr-3 font-medium ${
                        res.marginOfSafetyPct >= 0 ? "text-emerald-400" : "text-amber-400"
                      }`}
                    >
                      {fmtPct(res.marginOfSafetyPct, 1)}
                    </td>
                    <td className="py-2 pr-3 font-semibold text-white">
                      {res.reverseDcfImpliedGrowthPct.toFixed(1)}%/yr
                    </td>
                    <td className="py-2 pr-3 font-semibold text-emerald-300">
                      ${base.projectedPrice.toFixed(2)} ({fmtPct(base.impliedCagrPct, 1)})
                    </td>
                    <td className="py-2 pr-3 text-slate-300">
                      {res.annualizedVolatilityPct.toFixed(0)}% / {res.beta.toFixed(2)}
                    </td>
                    <td className="py-2 pr-3">{res.probDoublePct.toFixed(0)}%</td>
                    <td className="no-print py-2">
                      {compareTickers.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setCompareTickers((prev) => prev.filter((t) => t !== res.ticker))
                          }
                          className="rounded p-1 text-slate-500 hover:text-rose-400"
                          aria-label={`Remove ${res.ticker}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* DCF Sensitivity Matrix */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="text-sm font-semibold text-slate-200">
          DCF Intrinsic Value Sensitivity (Growth Rate vs. Discount Rate)
        </h3>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
          {result.sensitivityMatrix.map((cell) => {
            const undervalued = cell.intrinsicValue >= result.currentPrice;
            return (
              <div
                key={`${cell.growthRatePct}-${cell.discountRatePct}`}
                className={`rounded-lg border p-3 ${
                  undervalued
                    ? "border-emerald-500/30 bg-emerald-500/10"
                    : "border-slate-800 bg-slate-950/70"
                }`}
              >
                <p className="text-[11px] text-slate-400">
                  Gr {cell.growthRatePct.toFixed(1)}% · Disc {cell.discountRatePct.toFixed(1)}%
                </p>
                <p className={`mt-1 text-base font-bold ${undervalued ? "text-emerald-300" : "text-slate-200"}`}>
                  ${cell.intrinsicValue.toFixed(2)}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
