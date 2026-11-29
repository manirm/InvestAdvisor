import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  BookOpen,
  Bot,
  Bug,
  CandlestickChart,
  Database,
  Download,
  Filter,
  LineChart,
  MessageSquarePlus,
  PieChart,
  Printer,
  QrCode,
  Receipt,
  Share2,
  ShieldCheck,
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
import { ShariahTab } from "@/components/ShariahTab";
import { TradingTab, type StagedTradeDraft } from "@/components/TradingTab";
import { GuideTab } from "@/components/GuideTab";
import { StarterWizardModal } from "@/components/StarterWizardModal";
import { FeedbackModal } from "@/components/FeedbackModal";
import { TabNavBar, type NavTabItem } from "@/components/TabNavBar";
import {
  auditPortfolioShariah,
  type ShariahFundamentals,
  type ShariahStandard,
} from "@/lib/finance/shariah";

type TabId =
  | "portfolio"
  | "stockgrowth"
  | "montecarlo"
  | "screener"
  | "backtest"
  | "tax"
  | "shariah"
  | "trading"
  | "advisor"
  | "guide";

const TABS: Array<NavTabItem<TabId>> = [
  { id: "portfolio", label: "Portfolio & Rebalance", hint: "Holdings, CSV import, MPT optimizer & drift", icon: PieChart },
  { id: "shariah", label: "Shariah & Halal", hint: "5-standard audit, Wahed/SPUS picks, calendar & Zakat", icon: ShieldCheck },
  { id: "stockgrowth", label: "Stock Growth", hint: "2-stage DCF, Reverse DCF, CAPM & technicals", icon: TrendingUp },
  { id: "montecarlo", label: "Monte Carlo", hint: "Fat-tail retirement simulation & crash stress tests", icon: Activity },
  { id: "screener", label: "ETF / Stock Screener", hint: "Filter quality, yield, beta & P/E", icon: Filter },
  { id: "backtest", label: "Backtester", hint: "Historical allocation replay vs benchmarks", icon: LineChart },
  { id: "tax", label: "Tax & Zakat", hint: "Halal TLH scanner & withdrawal sequencing", icon: Receipt },
  { id: "trading", label: "Robinhood Trading", hint: "Encrypted vault, sync, Paper Dry-Run & HITL", icon: CandlestickChart },
  { id: "advisor", label: "Local AI (WebLLM)", hint: "On-device WebGPU advisor & trade proposals", icon: Bot },
  { id: "guide", label: "Beginner's Guide", hint: "7-chapter Halal & quant handbook + 40-term glossary", icon: BookOpen },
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
  const [shariahStandard, setShariahStandard] = useState<ShariahStandard>("AAOIFI");
  const [shariahFundamentals, setShariahFundamentals] = useState<
    Record<string, ShariahFundamentals>
  >({});
  const [stagedTradeDraft, setStagedTradeDraft] = useState<StagedTradeDraft | null>(null);
  const [showStarterWizard, setShowStarterWizard] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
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

  // Detect PWA Service Worker updates and offer 1-tap refresh
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onControllerChange = () => setUpdateAvailable(true);
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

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
        halalOnly: true,
      }),
    [state.portfolio.holdings]
  );

  const shariahAudit = useMemo(
    () => auditPortfolioShariah(state.portfolio.holdings, shariahStandard, shariahFundamentals),
    [state.portfolio.holdings, shariahStandard, shariahFundamentals]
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
              onClick={() => setShowStarterWizard(true)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 font-semibold text-emerald-200 hover:bg-emerald-500/25"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
              <span>Halal Wizard</span>
            </button>
            <button
              type="button"
              onClick={handleLoadSample}
              title="Load Sample Multi-Account Portfolio"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:border-emerald-500/40"
            >
              <Database className="h-3.5 w-3.5 text-slate-400" />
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
              onClick={() => setShowFeedback(true)}
              title="Send Feedback or Report Confusing Metric"
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-slate-200 hover:border-sky-500/40"
            >
              <MessageSquarePlus className="h-3.5 w-3.5 text-sky-400" />
              <span className="hidden sm:inline">Feedback</span>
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

        {/* Navigation Tabs with Edge-Fade, Scroll Chevrons & All-Tools Grid */}
        <TabNavBar tabs={TABS} activeTab={activeTab} onSelectTab={switchTab} />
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
            <section className="print-card grid grid-cols-2 gap-4 rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900/95 to-slate-950 p-4 sm:p-5 lg:grid-cols-4">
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
        {activeTab === "tax" && (
          <TaxTab
            portfolio={state.portfolio}
            analysis={analysis}
            onStageTrade={(trade) => {
              setStagedTradeDraft({ ...trade, source: "tlh_swap" });
              switchTab("trading");
              showToast(`Pre-filled ${trade.side} ${trade.ticker} in Trading Tab ✓`);
            }}
          />
        )}
        {activeTab === "shariah" && (
          <ShariahTab
            portfolio={state.portfolio}
            analysis={analysis}
            macro={macroSnapshot}
            standard={shariahStandard}
            onChangeStandard={setShariahStandard}
            fundamentalsByTicker={shariahFundamentals}
            onUpdateFundamentals={setShariahFundamentals}
            onStageTrade={(trade) => {
              setStagedTradeDraft({ ...trade, source: "shariah_swap" });
              switchTab("trading");
              showToast(`Pre-filled ${trade.side} ${trade.ticker} in Trading Tab ✓`);
            }}
            onAskAdvisor={(prompt) => {
              setAdvisorPrompt(prompt);
              switchTab("advisor");
            }}
          />
        )}
        {activeTab === "trading" && (
          <TradingTab
            portfolio={state.portfolio}
            analysis={analysis}
            shariahStandard={shariahStandard}
            fundamentalsByTicker={shariahFundamentals}
            incomingDraft={stagedTradeDraft}
            onClearIncomingDraft={() => setStagedTradeDraft(null)}
            onSyncPortfolioHoldings={(holdings, cashUsd) => {
              setState((prev) => ({
                ...prev,
                portfolio: {
                  ...prev.portfolio,
                  name: "Robinhood Synced Portfolio",
                  holdings,
                  cashContribution: cashUsd,
                },
              }));
              showToast(`Imported ${holdings.length} Robinhood positions into portfolio ✓`);
            }}
          />
        )}
        {activeTab === "advisor" && (
          <AdvisorTab
            analysis={analysis}
            tlh={tlh}
            activeStock={activeStockResult}
            macro={macroSnapshot}
            sentiment={sentimentSnapshot}
            shariahAudit={shariahAudit}
            localPower={state.localPower}
            prefilledQuestion={advisorPrompt}
            onChangeLocalPower={(next) => setState((prev) => ({ ...prev, localPower: next }))}
            onStageTrade={(trade) => {
              setStagedTradeDraft({ ...trade, source: "webllm_plan" });
              switchTab("trading");
              showToast(`Staged AI proposal ${trade.side} ${trade.ticker} in Trading Tab ✓`);
            }}
          />
        )}
        {activeTab === "guide" && (
          <GuideTab onNavigateTab={(nextTab) => switchTab(nextTab as TabId)} />
        )}

        {/* Footer, License & Legal Disclaimer */}
        <footer className="mt-10 space-y-4 border-t border-slate-800/80 pt-5 text-xs text-slate-400">
          <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
            <div className="space-y-0.5">
              <div className="font-semibold text-slate-200">
                InvestAdvisor <span className="font-normal text-slate-500">&bull; Private &amp; Local-First</span>
              </div>
              <div className="text-[11px] text-slate-400">
                Developed by <strong className="text-slate-200">Mohammed Maniruzzaman</strong> &bull;{" "}
                <a href="mailto:manir@duck.com" className="text-emerald-400 hover:underline">
                  manir@duck.com
                </a>
              </div>
              <div className="text-[11px] text-slate-500">
                &copy; {new Date().getFullYear()} InvestAdvisor &bull; Licensed under the{" "}
                <strong className="text-slate-400">MIT License</strong>.
              </div>
            </div>
            <div className="no-print flex flex-wrap items-center gap-3 text-[11px]">
              <button
                type="button"
                onClick={() => setShowFeedback(true)}
                className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 underline"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                Send Feedback
              </button>
              <button
                type="button"
                onClick={handleCopyDiagnostics}
                className="inline-flex shrink-0 items-center gap-1 text-slate-400 hover:text-white"
              >
                <Bug className="h-3.5 w-3.5" />
                Copy Debug Report
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/90 bg-slate-900/60 p-3.5 text-[11px] leading-relaxed text-slate-400">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-slate-200">
              <span aria-hidden="true">⚖️</span>
              <span>Legal, Financial &amp; Investment Disclaimer</span>
            </div>
            <p>
              {DISCLAIMER_TEXT} All portfolio projections, DCF valuations, Monte Carlo simulations, and Shariah screens are hypothetical educational models based on market data and user assumptions and do not guarantee future performance. All personal portfolio data is stored locally in your browser. Consult a licensed fiduciary financial advisor, CPA, or qualified scholar before making investment decisions.
            </p>
          </div>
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

      {/* 30-Second Starter Halal Portfolio Wizard */}
      {showStarterWizard && (
        <StarterWizardModal
          onApply={(starterPortfolio) => {
            setState((prev) => ({ ...prev, portfolio: starterPortfolio }));
            showToast(`Loaded ${starterPortfolio.name} ✓`);
          }}
          onClose={() => setShowStarterWizard(false)}
        />
      )}

      {showFeedback && (
        <FeedbackModal activeTab={activeTab} onClose={() => setShowFeedback(false)} />
      )}

      {/* PWA New Version Banner */}
      {updateAvailable && (
        <div className="fixed top-16 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-sky-500/40 bg-slate-900 px-4 py-2 text-xs text-sky-200 shadow-2xl">
          <span>New version of InvestAdvisor is ready.</span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md bg-sky-600 px-2.5 py-1 font-semibold text-white hover:bg-sky-500"
          >
            Tap to Refresh
          </button>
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
