import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  HelpCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  auditPortfolioShariah,
  calculatePortfolioZakat,
  screenTickerShariah,
  SHARIAH_STANDARD_RULES,
  type PortfolioShariahAudit,
  type ShariahFundamentals,
  type ShariahStandard,
  type ShariahScreenResult,
} from "@/lib/finance/shariah";
import { buildHalalScreenerHandoffPayload, buildZakatHandoffPayload, createHandoffUrl } from "@/lib/hub/hubAdapter";
import { HalalInsightsPanel } from "@/components/HalalInsightsPanel";
import { fmtCurrency } from "@/lib/format";
import type { MacroSnapshot } from "@/lib/market/liveMarket";
import type { PortfolioAnalysis, PortfolioConfig } from "@/types/finance";

interface ShariahTabProps {
  portfolio: PortfolioConfig;
  analysis: PortfolioAnalysis;
  macro?: MacroSnapshot | null;
  standard: ShariahStandard;
  onChangeStandard: (next: ShariahStandard) => void;
  fundamentalsByTicker: Record<string, ShariahFundamentals>;
  onUpdateFundamentals: (next: Record<string, ShariahFundamentals>) => void;
  onStageTrade?: (trade: {
    ticker: string;
    side: "BUY" | "SELL";
    notionalUsd: number;
    rationale: string;
  }) => void;
  onAskAdvisor?: (prompt: string) => void;
}

type SubView = "audit" | "ideas" | "insights" | "screener" | "zakat";

export function ShariahTab({
  portfolio,
  analysis,
  macro,
  standard,
  onChangeStandard,
  fundamentalsByTicker,
  onUpdateFundamentals,
  onStageTrade,
  onAskAdvisor,
}: ShariahTabProps) {
  const [subView, setSubView] = useState<SubView>("audit");
  const [syncingLive, setSyncingLive] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  // Single ticker screener state
  const [queryTicker, setQueryTicker] = useState("MSFT");
  const [singleResult, setSingleResult] = useState<ShariahScreenResult | null>(null);
  const [screeningSingle, setScreeningSingle] = useState(false);

  // Zakat settings
  const [zakatMethod, setZakatMethod] = useState<"long_term_investor" | "active_trader">(
    "long_term_investor"
  );
  const [zakatableRatioPct, setZakatableRatioPct] = useState(30);

  const audit: PortfolioShariahAudit = useMemo(
    () => auditPortfolioShariah(portfolio.holdings, standard, fundamentalsByTicker),
    [portfolio.holdings, standard, fundamentalsByTicker]
  );

  const goldPrice = useMemo(() => {
    const g = macro?.indices?.find((i) => i.symbol === "GC=F")?.price;
    return g && g > 500 ? g : 2650;
  }, [macro]);

  const zakat = useMemo(
    () =>
      calculatePortfolioZakat({
        holdings: portfolio.holdings,
        method: zakatMethod,
        longTermZakatableRatio: zakatableRatioPct / 100,
        goldPricePerOz: goldPrice,
        annualPurificationUsd: audit.totalAnnualPurification,
      }),
    [portfolio.holdings, zakatMethod, zakatableRatioPct, goldPrice, audit.totalAnnualPurification]
  );

  const handleRefreshLiveFundamentals = async () => {
    const tickers = Array.from(new Set(portfolio.holdings.map((h) => h.ticker.toUpperCase())));
    if (tickers.length === 0) return;
    setSyncingLive(true);
    setSyncMsg(null);
    try {
      const merged: Record<string, ShariahFundamentals> = { ...fundamentalsByTicker };
      for (let i = 0; i < tickers.length; i += 25) {
        const chunk = tickers.slice(i, i + 25).join(",");
        const res = await fetch(`/api/shariah/batch?tickers=${encodeURIComponent(chunk)}`);
        if (res.ok) {
          const json = (await res.json()) as { items?: Record<string, ShariahFundamentals> };
          if (json.items) {
            Object.assign(merged, json.items);
          }
        }
      }
      onUpdateFundamentals(merged);
      setSyncMsg(`Refreshed live Shariah fundamentals for ${tickers.length} holdings ✓`);
    } catch {
      setSyncMsg("Live Yahoo fundamentals unavailable — using instant offline Shariah baseline.");
    } finally {
      setSyncingLive(false);
    }
  };

  const handleScreenSingle = async (tickerOverride?: string) => {
    const sym = (tickerOverride ?? queryTicker).trim().toUpperCase();
    if (!sym) return;
    setQueryTicker(sym);
    setScreeningSingle(true);
    try {
      let fund: ShariahFundamentals | null = fundamentalsByTicker[sym] ?? null;
      try {
        const res = await fetch(`/api/shariah/fundamentals?ticker=${encodeURIComponent(sym)}`);
        if (res.ok) {
          fund = (await res.json()) as ShariahFundamentals;
          onUpdateFundamentals({ ...fundamentalsByTicker, [sym]: fund });
        }
      } catch {
        // Offline fallback
      }
      setSingleResult(screenTickerShariah(sym, standard, fund));
    } finally {
      setScreeningSingle(false);
    }
  };

  const zakatHref = createHandoffUrl("zakat-calc", buildZakatHandoffPayload(analysis));
  const halalHref = createHandoffUrl(
    "halal-screener",
    buildHalalScreenerHandoffPayload(portfolio.holdings.map((h) => h.ticker))
  );

  const statusBadge = (status: ShariahScreenResult["status"], certified?: boolean) => {
    if (status === "COMPLIANT") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          {certified ? "Certified Shariah ETF" : "Halal Compliant"}
        </span>
      );
    }
    if (status === "QUESTIONABLE") {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
          <HelpCircle className="h-3 w-3" />
          Review 10-K
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-rose-300">
        <XCircle className="h-3 w-3" />
        Non-Compliant
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header & Standard Selector */}
      <div className="print-card rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/40 via-slate-900/90 to-slate-950 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              <h2 className="text-base font-bold text-white">
                Islamic Investing &amp; Shariah Compliance Hub
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-300">
              {SHARIAH_STANDARD_RULES[standard].description}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={standard}
              onChange={(e) => onChangeStandard(e.target.value as ShariahStandard)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-white"
            >
              {(Object.keys(SHARIAH_STANDARD_RULES) as ShariahStandard[]).map((std) => (
                <option key={std} value={std}>
                  {SHARIAH_STANDARD_RULES[std].label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleRefreshLiveFundamentals}
              disabled={syncingLive}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingLive ? "animate-spin" : ""}`} />
              {syncingLive ? "Screening..." : "Refresh Live Ratios"}
            </button>
          </div>
        </div>

        {syncMsg && <p className="mt-2 text-[11px] text-emerald-300">{syncMsg}</p>}

        {/* KPI Row */}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <p className="text-[11px] uppercase text-slate-400">Shariah Compliant</p>
            <p className="mt-1 text-xl font-bold text-emerald-400">{audit.compliantPct}%</p>
            <p className="text-[11px] text-slate-400">{fmtCurrency(audit.compliantValue)}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <p className="text-[11px] uppercase text-slate-400">Flagged / Non-Compliant</p>
            <p className="mt-1 text-xl font-bold text-rose-400">
              {fmtCurrency(audit.nonCompliantValue)}
            </p>
            <p className="text-[11px] text-slate-400">
              {audit.holdings.filter((h) => h.suggestedAction === "SELL_AND_REPLACE").length} holding(s)
            </p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <p className="text-[11px] uppercase text-slate-400">Est. Annual Purification</p>
            <p className="mt-1 text-xl font-bold text-amber-300">
              {fmtCurrency(audit.totalAnnualPurification)}
            </p>
            <p className="text-[11px] text-slate-400">Donate impure dividend portion</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <p className="text-[11px] uppercase text-slate-400">Est. Annual Zakat (2.5%)</p>
            <p className="mt-1 text-xl font-bold text-purple-300">
              {fmtCurrency(zakat.zakatDueUsd)}
            </p>
            <p className="text-[11px] text-slate-400">
              Gold Nisab {fmtCurrency(zakat.goldNisabUsd)}
            </p>
          </div>
        </div>

        {/* Sub-view Switcher */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: "audit", label: "Portfolio Audit & Swaps" },
                { id: "ideas", label: "Halal Dividend & Growth Picks" },
                { id: "insights", label: "Dividend Calendar, Overlap & Ledger" },
                { id: "screener", label: "Single Stock Screener" },
                { id: "zakat", label: "Zakat & Purification" },
              ] as Array<{ id: SubView; label: string }>
            ).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setSubView(v.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  subView === v.id
                    ? "bg-emerald-500 text-slate-950"
                    : "border border-slate-800 bg-slate-900 text-slate-300 hover:text-white"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          {onAskAdvisor && (
            <button
              type="button"
              onClick={() =>
                onAskAdvisor(
                  `Create a step-by-step Halal transition plan under ${standard}: list which non-compliant positions to divest, tax-aware order, and how to redeploy into dividend-paying Halal ETFs (HLAL, SPUS, UMMA, SPSK) and Halal dividend-growth stocks.`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Draft WebLLM Halal Plan
            </button>
          )}
        </div>
      </div>

      {/* Sub-view 1: Portfolio Audit & Swaps */}
      {subView === "audit" && (
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Portfolio Shariah Audit ({audit.holdings.length} Holdings)
              </h3>
              <p className="text-xs text-slate-400">
                Non-compliant positions are listed first with certified Shariah ETF (Wahed / SP Funds) &amp; Halal dividend-growth replacement ideas.
              </p>
            </div>
            <a
              href={halalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="no-print inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:border-emerald-500/40 hover:text-white"
            >
              Open HalalScreener <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="mt-4 space-y-3">
            {audit.holdings.map((h) => (
              <div
                key={`${h.ticker}-${h.accountType}`}
                className={`rounded-xl border p-4 ${
                  h.suggestedAction === "SELL_AND_REPLACE"
                    ? "border-rose-500/30 bg-rose-950/15"
                    : h.suggestedAction === "REVIEW"
                    ? "border-amber-500/30 bg-amber-950/10"
                    : "border-slate-800 bg-slate-950/60"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">{h.ticker}</span>
                      <span className="text-xs text-slate-400">{h.name}</span>
                      {statusBadge(h.screen.status, h.screen.certifiedShariahEtf)}
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                        {h.accountType}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-300">{h.screen.summary}</p>
                  </div>
                  <div className="text-right text-xs">
                    <p className="font-bold text-white">{fmtCurrency(h.marketValue)}</p>
                    <p className="text-[11px] text-slate-400">
                      {h.shares} sh · Div {h.screen.dividendYieldPct}%
                    </p>
                    {h.annualPurificationEst > 0 && (
                      <p className="text-[11px] text-amber-300">
                        Purify ~{fmtCurrency(h.annualPurificationEst)}/yr
                      </p>
                    )}
                  </div>
                </div>

                {h.alternatives.length > 0 && (
                  <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/80 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        Recommended Halal Replacements (Dividend &amp; Growth)
                      </span>
                      {onStageTrade && (
                        <button
                          type="button"
                          onClick={() =>
                            onStageTrade({
                              ticker: h.ticker,
                              side: "SELL",
                              notionalUsd: h.marketValue,
                              rationale: `Divest non-compliant ${h.ticker} (${standard} screen)`,
                            })
                          }
                          className="rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/25"
                        >
                          Stage SELL {h.ticker}
                        </button>
                      )}
                    </div>
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {h.alternatives.map((alt) => (
                        <div
                          key={alt.ticker}
                          className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-900/80 p-2.5 text-xs"
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-white">{alt.ticker}</span>
                              {alt.certifiedShariahEtf && (
                                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                  Shariah ETF
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-400">{alt.name}</p>
                            <p className="mt-1 text-[11px] text-slate-300">
                              Yield <strong>{alt.dividendYieldPct}%</strong> · 5Y CAGR{" "}
                              <strong>{alt.histCagrPct}%</strong>
                            </p>
                          </div>
                          {onStageTrade && (
                            <button
                              type="button"
                              onClick={() =>
                                onStageTrade({
                                  ticker: alt.ticker,
                                  side: "BUY",
                                  notionalUsd: Math.min(h.marketValue, 500),
                                  rationale: `Halal replacement for ${h.ticker}: ${alt.rationale}`,
                                })
                              }
                              className="mt-2 w-full rounded-md bg-emerald-600/90 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                            >
                              Stage BUY {alt.ticker}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-view 2: Halal Dividend & Growth Ideas */}
      {subView === "ideas" && (
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-white">
            Top Halal Dividend &amp; Growth Candidates (Wahed, SP Funds &amp; Screened Equities)
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Ranked by dividend yield, 5-year compounding, balance-sheet quality, and certified Shariah ETF status.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {audit.topHalalDividendPicks.map((item) => (
              <div
                key={item.ticker}
                className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white">{item.ticker}</span>
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      {item.certifiedShariahEtf ? "Certified Shariah ETF" : `Score ${item.score}`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-slate-300">{item.name}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{item.rationale}</p>
                  <div className="mt-3 flex items-center justify-between text-xs text-slate-200">
                    <span>
                      Yield: <strong className="text-emerald-400">{item.dividendYieldPct}%</strong>
                    </span>
                    <span>
                      5Y CAGR: <strong className="text-sky-400">{item.histCagrPct}%</strong>
                    </span>
                    <span>~{fmtCurrency(item.price)}</span>
                  </div>
                </div>
                {onStageTrade && (
                  <button
                    type="button"
                    onClick={() =>
                      onStageTrade({
                        ticker: item.ticker,
                        side: "BUY",
                        notionalUsd: 100,
                        rationale: `Halal dividend/growth pick (${item.ticker}): ${item.rationale}`,
                      })
                    }
                    className="mt-3 w-full rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                  >
                    Stage BUY Proposal ({item.ticker})
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-view 2b: Dividend Calendar, Overlap X-Ray, Drift & Purification Ledger */}
      {subView === "insights" && (
        <HalalInsightsPanel holdings={portfolio.holdings} audit={audit} />
      )}

      {/* Sub-view 3: Single Ticker Screener */}
      {subView === "screener" && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-white">Single Stock / ETF Shariah Screener</h3>
          <p className="mt-1 text-xs text-slate-400">
            Screen any U.S. stock or ETF against {SHARIAH_STANDARD_RULES[standard].label}.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              value={queryTicker}
              onChange={(e) => setQueryTicker(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === "Enter" && handleScreenSingle()}
              placeholder="Enter ticker (e.g. MSFT, HLAL, SPUS, JPM)"
              className="w-60 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
            <button
              type="button"
              onClick={() => handleScreenSingle()}
              disabled={screeningSingle}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {screeningSingle ? "Screening..." : "Screen Ticker"}
            </button>
            {["HLAL", "SPUS", "MSFT", "JNJ", "JPM"].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => handleScreenSingle(t)}
                className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:border-emerald-500/40 hover:text-white"
              >
                {t}
              </button>
            ))}
          </div>

          {singleResult && (
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-white">{singleResult.ticker}</span>
                    <span className="text-xs text-slate-400">{singleResult.name}</span>
                    {statusBadge(singleResult.status, singleResult.certifiedShariahEtf)}
                  </div>
                  <p className="mt-1 text-xs text-slate-300">{singleResult.summary}</p>
                </div>
                <div className="text-right text-xs text-slate-300">
                  <p className="font-bold text-white">{fmtCurrency(singleResult.price)}</p>
                  <p>
                    Div {singleResult.dividendYieldPct}% · Purify {singleResult.purificationPct}%
                  </p>
                </div>
              </div>

              {singleResult.businessFlags.length > 0 && (
                <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
                  <strong className="inline-flex items-center gap-1">
                    <AlertTriangle className="h-3.5 w-3.5" /> Business Screen Flags:
                  </strong>{" "}
                  {singleResult.businessFlags.join(", ")}
                </div>
              )}

              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {singleResult.ratios.map((r) => (
                  <div
                    key={r.id}
                    className={`rounded-lg border p-3 text-xs ${
                      r.passed
                        ? "border-emerald-500/30 bg-emerald-500/5"
                        : "border-rose-500/30 bg-rose-500/5"
                    }`}
                  >
                    <p className="font-semibold text-white">{r.label}</p>
                    <p className="mt-1 text-sm font-bold text-slate-100">
                      {r.valuePct !== null ? `${r.valuePct.toFixed(1)}%` : "N/A"}{" "}
                      <span className="text-[11px] font-normal text-slate-400">
                        (limit &lt; {r.thresholdPct}%)
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">{r.detail}</p>
                  </div>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>
                  Source: {singleResult.dataSource} · Educational screening only — verify with a qualified Shariah scholar.
                </span>
                {singleResult.secEdgarUrl && (
                  <a
                    href={singleResult.secEdgarUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-300 hover:bg-sky-500/20"
                  >
                    Official SEC {singleResult.secFilingForm || "10-K"} Filings
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Sub-view 4: Zakat & Purification */}
      {subView === "zakat" && (
        <div className="print-card rounded-xl border border-purple-500/30 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Coins className="h-5 w-5 text-purple-300" />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Zakat, Nisab &amp; Dividend Purification Calculator
                </h3>
                <p className="text-xs text-slate-400">
                  Live Gold benchmark: {fmtCurrency(zakat.goldPricePerOz)}/oz → Gold Nisab (85g):{" "}
                  <strong className="text-white">{fmtCurrency(zakat.goldNisabUsd)}</strong> · Silver Nisab (595g):{" "}
                  <strong className="text-white">{fmtCurrency(zakat.silverNisabUsd)}</strong>
                </p>
              </div>
            </div>
            <a
              href={zakatHref}
              target="_blank"
              rel="noopener noreferrer"
              className="no-print inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-purple-500"
            >
              Open in ZakatCalc <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-300">
              Scholarly Methodology
              <select
                value={zakatMethod}
                onChange={(e) =>
                  setZakatMethod(e.target.value as "long_term_investor" | "active_trader")
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
              >
                <option value="long_term_investor">
                  Long-Term Investor (Zakatable Current-Asset Proxy %)
                </option>
                <option value="active_trader">
                  Active Trader / Full Market Value (100% × 2.5%)
                </option>
              </select>
            </label>
            {zakatMethod === "long_term_investor" && (
              <label className="text-xs text-slate-300">
                Long-Term Equity Zakatable Ratio (%)
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={zakatableRatioPct}
                  onChange={(e) =>
                    setZakatableRatioPct(Math.min(Math.max(Number(e.target.value) || 30, 10), 100))
                  }
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
                />
              </label>
            )}
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <p className="text-[11px] uppercase text-slate-400">Zakatable Portfolio Base</p>
              <p className="mt-1 text-xl font-bold text-white">
                {fmtCurrency(zakat.zakatableValue)}
              </p>
              <p className="text-[11px] text-slate-400">
                {zakat.aboveGoldNisab ? "Above Gold Nisab ✓" : "Below Gold Nisab"}
              </p>
            </div>
            <div className="rounded-xl border border-purple-500/30 bg-purple-500/10 p-3.5">
              <p className="text-[11px] uppercase text-purple-200">Estimated Zakat Due (2.5%)</p>
              <p className="mt-1 text-xl font-bold text-purple-200">
                {fmtCurrency(zakat.zakatDueUsd)}
              </p>
              <p className="text-[11px] text-purple-300/80">After 1 lunar year (Hawl)</p>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5">
              <p className="text-[11px] uppercase text-amber-200">Dividend Purification (Charity)</p>
              <p className="mt-1 text-xl font-bold text-amber-200">
                {fmtCurrency(zakat.annualPurificationUsd)}
              </p>
              <p className="text-[11px] text-amber-300/80">Separate from Zakat</p>
            </div>
          </div>

          <ul className="mt-4 list-disc space-y-1 pl-5 text-xs text-slate-400">
            {zakat.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
