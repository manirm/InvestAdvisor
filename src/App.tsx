import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Bug,
  Download,
  Filter,
  LineChart,
  PieChart,
  Printer,
  QrCode,
  Receipt,
  Share2,
  Sparkles,
  TrendingUp,
  Upload,
  X,
} from "lucide-react";
import { createSamplePortfolio } from "@/lib/data/marketCatalog";
import { analyzePortfolio } from "@/lib/finance/portfolio";
import { analyzeTaxLossHarvesting } from "@/lib/finance/tax";
import { fmtCurrency, fmtPct } from "@/lib/format";
import {
  buildRedactedDiagnosticReport,
  consumeIncomingHash,
  createTransferUrl,
  downloadBackupFile,
  HUB_HOME_URL,
  loadLocalState,
  parseBackupFile,
  saveLocalState,
} from "@/lib/hub/hubAdapter";
import { DISCLAIMER_TEXT } from "@/lib/ai/advisorEngine";
import type { MacroSnapshot, MarketSentimentSnapshot } from "@/lib/market/liveMarket";
import type { AppState, StockGrowthResult } from "@/types/finance";
import { HubHandoffStrip } from "@/components/HubHandoffStrip";
import { MacroBar } from "@/components/MacroBar";
import { PortfolioTab } from "@/components/PortfolioTab";
import { StockGrowthTab } from "@/components/StockGrowthTab";
import { MonteCarloTab } from "@/components/MonteCarloTab";
import { ScreenerTab } from "@/components/ScreenerTab";
import { BacktestTab } from "@/components/BacktestTab";
import { TaxTab } from "@/components/TaxTab";
import { AdvisorTab } from "@/components/AdvisorTab";

type TabId = "portfolio" | "stockgrowth" | "montecarlo" | "screener" | "backtest" | "tax" | "advisor";

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "portfolio", label: "Portfolio & Rebalance", icon: PieChart },
  { id: "stockgrowth", label: "Stock Growth", icon: TrendingUp },
  { id: "montecarlo", label: "Monte Carlo", icon: Activity },
  { id: "screener", label: "ETF / Stock Screener", icon: Filter },
  { id: "backtest", label: "Backtester", icon: LineChart },
  { id: "tax", label: "Tax & Zakat", icon: Receipt },
  { id: "advisor", label: "Local AI (WebLLM)", icon: Bot },
];

function createDefaultState(): AppState {
  return {
    portfolio: createSamplePortfolio(),
    localPower: {
      enableLocalApi: false,
      localApiUrl: "http://localhost:8001",
      enableLocalLlmServer: false,
      localLlmUrl: "http://localhost:13305/api/v1",
      localLlmModel: "Qwen2.5-7B-Instruct-Hybrid",
    },
    lastStockTicker: "MSFT",
  };
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadLocalState(createDefaultState()));
  const [activeTab, setActiveTab] = useState<TabId>("portfolio");
  const [activeStockResult, setActiveStockResult] = useState<StockGrowthResult | null>(null);
  const [macroSnapshot, setMacroSnapshot] = useState<MacroSnapshot | null>(null);
  const [sentimentSnapshot, setSentimentSnapshot] = useState<MarketSentimentSnapshot | null>(null);
  const [advisorPrompt, setAdvisorPrompt] = useState<string>("");
  const [toast, setToast] = useState<string | null>(null);
  const [transferModalUrl, setTransferModalUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  // Persist locally on change
  useEffect(() => {
    saveLocalState(state);
  }, [state]);

  // Handle incoming #state= or #handoff= payloads from Family App Hub siblings
  useEffect(() => {
    const incoming = consumeIncomingHash();
    if (!incoming) return;
    if (incoming.type === "state" && incoming.state) {
      setState(incoming.state);
      showToast("Loaded transferred InvestAdvisor state ✓");
    } else if (incoming.type === "handoff" && incoming.payload) {
      const p = incoming.payload;
      if (Array.isArray(p.tickers) && p.tickers.length > 0 && typeof p.tickers[0] === "string") {
        const firstTicker = p.tickers[0].toUpperCase();
        setState((prev) => ({ ...prev, lastStockTicker: firstTicker }));
        setActiveTab("stockgrowth");
        showToast(`Imported ticker ${firstTicker} from ${incoming.sourceApp ?? "Family Hub"} ✓`);
      } else {
        showToast(`Received handoff from ${incoming.sourceApp ?? "Family Hub"} ✓`);
      }
    }
  }, []);

  const analysis = useMemo(() => analyzePortfolio(state.portfolio), [state.portfolio]);
  const tlh = useMemo(
    () =>
      analyzeTaxLossHarvesting({
        holdings: state.portfolio.holdings,
        marginalTaxRate: 0.32,
        longTermCapGainsRate: 0.15,
        minLossThreshold: 500,
      }),
    [state.portfolio.holdings]
  );

  const handleLoadSample = () => {
    setState((prev) => ({ ...prev, portfolio: createSamplePortfolio() }));
    showToast("Sample multi-account portfolio loaded ✓");
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const restored = parseBackupFile(text, createDefaultState());
      setState(restored);
      showToast("Backup restored successfully ✓");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to import backup");
    } finally {
      e.target.value = "";
    }
  };

  const handleShareSummary = async () => {
    const m = analysis.metrics;
    const text = [
      `📊 InvestAdvisor Summary (${analysis.name})`,
      `• Portfolio Value: ${fmtCurrency(m.totalValue)} (${fmtPct(m.totalUnrealizedGainPct, 1)} unrealized)`,
      `• Expected Return / Vol: ${m.expectedAnnualReturn}% / ${m.annualizedVolatility}% (Sharpe ${m.sharpeRatio})`,
      `• Est. TLH Tax Savings: ${fmtCurrency(tlh.totalEstimatedTaxSavings)}`,
      `• Zakatable Value: ${fmtCurrency(analysis.zakatSummary.totalZakatableValue)} (Est. 2.5%: ${fmtCurrency(analysis.zakatSummary.estimatedZakatDue)})`,
      activeStockResult
        ? `• Stock Focus (${activeStockResult.ticker}): $${activeStockResult.currentPrice} vs. DCF $${activeStockResult.dcfIntrinsicValue}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    if (navigator.share) {
      try {
        await navigator.share({ title: "InvestAdvisor Summary", text });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    await navigator.clipboard?.writeText(text);
    showToast("Summary copied to clipboard ✓");
  };

  const handleCopyDiagnostics = async () => {
    const report = buildRedactedDiagnosticReport();
    await navigator.clipboard?.writeText(report);
    showToast("Redacted diagnostic report copied ✓");
  };

  const switchTab = (nextTab: TabId) => {
    setActiveTab(nextTab);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleJumpToStock = (ticker: string) => {
    setState((prev) => ({ ...prev, lastStockTicker: ticker.toUpperCase() }));
    switchTab("stockgrowth");
  };

  const activeRebalanceCount = analysis.rebalanceTrades.filter((t) => t.action !== "HOLD").length;

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100">
      {/* Header */}
      <header className="no-print sticky top-0 z-20 border-b border-slate-800/80 bg-[#090d16]/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <a
              href={HUB_HOME_URL}
              rel="noopener noreferrer"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-emerald-500/40 hover:text-white"
            >
              <span>⊞</span>
              <span>Family Hub</span>
            </a>
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/20 to-sky-500/20 text-emerald-400 ring-1 ring-emerald-500/30">
                <Activity className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-sm font-bold tracking-tight text-white sm:text-base">
                  InvestAdvisor
                </h1>
                <p className="text-[11px] text-slate-400">
                  🔒 Local-First Quant &amp; WebLLM Studio
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={handleLoadSample}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:border-emerald-500/40"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Sample Data</span>
            </button>
            <button
              type="button"
              onClick={() => downloadBackupFile(state)}
              title="Export JSON Backup"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:border-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Export</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Import JSON Backup"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:border-slate-700"
            >
              <Upload className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Import</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => setTransferModalUrl(createTransferUrl(state))}
              title="Private #state= Device Transfer Link"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:border-slate-700"
            >
              <QrCode className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden md:inline">Transfer</span>
            </button>
            <button
              type="button"
              onClick={handleShareSummary}
              title="Share / Copy WhatsApp Summary"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:border-slate-700"
            >
              <Share2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              title="Print 1-Page Worksheet"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:border-slate-700"
            >
              <Printer className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto max-w-7xl overflow-x-auto px-4 sm:px-6 no-scrollbar">
          <nav className="flex gap-1 pb-2">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => switchTab(tab.id)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs transition ${
                    isActive
                      ? "bg-emerald-500 font-semibold text-slate-950 shadow-md shadow-emerald-950/50"
                      : "font-medium text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Live Macro Indices & Market Regime Strip */}
      <MacroBar
        onMacroLoaded={setMacroSnapshot}
        onSentimentLoaded={setSentimentSnapshot}
        onApplyRiskFreeRate={(rf) => {
          setState((prev) => ({
            ...prev,
            portfolio: { ...prev.portfolio, riskFreeRate: rf },
          }));
          showToast(`Risk-free rate synced to ${(rf * 100).toFixed(2)}% (10Y Treasury) ✓`);
        }}
      />

      {/* Main Content */}
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {/* Active Tab Workspace */}
        {activeTab === "portfolio" && (
          <>
            {/* 3-Second Primary Headline Card (Portfolio Home Only) */}
            <section className="print-card grid grid-cols-1 gap-4 rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900/95 to-slate-950 p-5 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Total Portfolio Value
                </p>
                <p className="mt-1 text-2xl font-bold text-white">
                  {fmtCurrency(analysis.metrics.totalValue)}
                </p>
                <p
                  className={`mt-0.5 text-xs font-medium ${
                    analysis.metrics.totalUnrealizedGain >= 0
                      ? "text-emerald-400"
                      : "text-rose-400"
                  }`}
                >
                  {fmtCurrency(analysis.metrics.totalUnrealizedGain)} (
                  {fmtPct(analysis.metrics.totalUnrealizedGainPct, 1)}) unrealized
                </p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Risk-Adjusted Profile
                </p>
                <p className="mt-1 text-2xl font-bold text-emerald-400">
                  {analysis.metrics.expectedAnnualReturn}%{" "}
                  <span className="text-sm font-normal text-slate-400">exp/yr</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Vol {analysis.metrics.annualizedVolatility}% · Sharpe{" "}
                  {analysis.metrics.sharpeRatio}
                </p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Actionable Signals
                </p>
                <p className="mt-1 text-2xl font-bold text-sky-400">
                  {activeRebalanceCount}{" "}
                  <span className="text-sm font-normal text-slate-400">rebalance trades</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  TLH Savings: {fmtCurrency(tlh.totalEstimatedTaxSavings)}
                </p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">
                  Zakat &amp; Tax Buckets
                </p>
                <p className="mt-1 text-2xl font-bold text-purple-300">
                  {fmtCurrency(analysis.zakatSummary.estimatedZakatDue)}{" "}
                  <span className="text-sm font-normal text-slate-400">est. Zakat</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Taxable {fmtCurrency(analysis.balancesByAccount.Taxable, true)} · Ret{" "}
                  {fmtCurrency(
                    analysis.balancesByAccount["Tax-Deferred"] + analysis.balancesByAccount.Roth,
                    true
                  )}
                </p>
              </div>
            </section>

            <PortfolioTab
              portfolio={state.portfolio}
              analysis={analysis}
              onChange={(nextPortfolio) =>
                setState((prev) => ({ ...prev, portfolio: nextPortfolio }))
              }
              onSelectTickerForGrowth={handleJumpToStock}
            />

            {/* Cross-App Family Hub Handoff Strip (below Portfolio workspace) */}
            <HubHandoffStrip analysis={analysis} activeStockTicker={state.lastStockTicker} />
          </>
        )}
        {activeTab === "stockgrowth" && (
          <StockGrowthTab
            initialTicker={state.lastStockTicker}
            riskFreeRate={state.portfolio.riskFreeRate}
            marketFearGreed={sentimentSnapshot?.score ?? null}
            onResultChange={setActiveStockResult}
            onAskWebLLMRealityCheck={(prompt) => {
              setAdvisorPrompt(prompt);
              switchTab("advisor");
            }}
          />
        )}
        {activeTab === "montecarlo" && <MonteCarloTab analysis={analysis} />}
        {activeTab === "screener" && (
          <ScreenerTab onSelectTickerForGrowth={handleJumpToStock} />
        )}
        {activeTab === "backtest" && <BacktestTab portfolio={state.portfolio} />}
        {activeTab === "tax" && <TaxTab portfolio={state.portfolio} analysis={analysis} />}
        {activeTab === "advisor" && (
          <AdvisorTab
            analysis={analysis}
            tlh={tlh}
            activeStock={activeStockResult}
            macro={macroSnapshot}
            sentiment={sentimentSnapshot}
            localPower={state.localPower}
            prefilledQuestion={advisorPrompt}
            onChangeLocalPower={(next) => setState((prev) => ({ ...prev, localPower: next }))}
          />
        )}

        {/* Footer */}
        <footer className="mt-10 flex flex-col items-center justify-between gap-2 border-t border-slate-800/80 pt-4 text-center text-[11px] text-slate-500 sm:flex-row sm:text-left">
          <span>{DISCLAIMER_TEXT}</span>
          <button
            type="button"
            onClick={handleCopyDiagnostics}
            className="no-print inline-flex shrink-0 items-center gap-1 text-slate-400 hover:text-white"
          >
            <Bug className="h-3.5 w-3.5" />
            Copy Debug Report
          </button>
        </footer>
      </main>

      {/* Private #state= Transfer Modal */}
      {transferModalUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Private Device-to-Device Transfer</h2>
              <button
                type="button"
                onClick={() => setTransferModalUrl(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              Your portfolio is encoded inside the private URL hash (<code>#state=</code>), which is
              never sent to any server. Open this link on your phone or tablet to restore your state.
            </p>
            <textarea
              readOnly
              rows={3}
              value={transferModalUrl}
              className="mt-3 w-full rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[11px] text-slate-300"
            />
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard?.writeText(transferModalUrl);
                  showToast("Private transfer link copied ✓");
                  setTransferModalUrl(null);
                }}
                className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Copy Transfer Link
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-emerald-500/40 bg-slate-900 px-4 py-2 text-xs font-semibold text-emerald-200 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
