import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import { fetchLiveHistory, fetchLiveQuotesBatch } from "@/lib/market/liveMarket";
import { optimizePortfolio } from "@/lib/finance/optimizer";
import { parseBrokerageCsv } from "@/lib/finance/brokerageCsv";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  AccountType,
  AssetClass,
  Holding,
  PortfolioAnalysis,
  PortfolioConfig,
  ZakatCategory,
} from "@/types/finance";
import { fmtCurrency, fmtPct } from "@/lib/format";
import { PortfolioSnowflakeCard } from "@/components/PortfolioSnowflakeCard";
import { PortfolioScenariosBar } from "@/components/PortfolioScenariosBar";
import { InfoTip } from "@/components/InfoTip";

const ASSET_CLASSES: AssetClass[] = [
  "US Equity",
  "International Equity",
  "Fixed Income",
  "Real Estate",
  "Commodities",
  "Cash",
];

const ACCOUNT_TYPES: AccountType[] = ["Taxable", "Tax-Deferred", "Roth"];

const ZAKAT_CATEGORIES: Array<{ value: ZakatCategory; label: string }> = [
  { value: "long_term_equity", label: "Long-Term Equity (30%)" },
  { value: "short_term_trade", label: "Short-Term Trade (100%)" },
  { value: "cash_equivalent", label: "Cash / Bonds (100%)" },
  { value: "gold_silver", label: "Gold / Silver (100%)" },
  { value: "exempt", label: "Exempt (0%)" },
];

const PIE_COLORS = ["#10b981", "#38bdf8", "#a855f7", "#f59e0b", "#f43f5e", "#64748b"];

interface PortfolioTabProps {
  portfolio: PortfolioConfig;
  analysis: PortfolioAnalysis;
  onChange: (next: PortfolioConfig) => void;
  onSelectTickerForGrowth: (ticker: string) => void;
}

export function PortfolioTab({
  portfolio,
  analysis,
  onChange,
  onSelectTickerForGrowth,
}: PortfolioTabProps) {
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [liveHist, setLiveHist] = useState<Record<string, Record<string, number>> | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  const handleImportBrokerageCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBrokerageCsv(text);
      onChange({
        ...portfolio,
        name: `${parsed.brokerage} Portfolio`,
        holdings: parsed.holdings,
      });
      setImportMsg(
        `Imported ${parsed.holdings.length} holdings from ${parsed.brokerage} ✓`
      );
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : "Could not parse brokerage CSV");
    } finally {
      e.target.value = "";
    }
  };

  const tickersKey = useMemo(
    () =>
      Array.from(new Set(portfolio.holdings.map((h) => h.ticker.trim().toUpperCase()).filter(Boolean)))
        .sort()
        .join(","),
    [portfolio.holdings]
  );

  useEffect(() => {
    let mounted = true;
    fetchLiveHistory(tickersKey.split(","), 5).then((res) => {
      if (mounted) setLiveHist(res?.seriesByTicker ?? null);
    });
    return () => {
      mounted = false;
    };
  }, [tickersKey]);

  const optimization = useMemo(
    () => optimizePortfolio(portfolio.holdings, portfolio.riskFreeRate, liveHist),
    [portfolio.holdings, portfolio.riskFreeRate, liveHist]
  );

  const applyOptimizedWeights = (weights: Record<string, number>) => {
    onChange({
      ...portfolio,
      holdings: portfolio.holdings.map((h) => {
        const w = weights[h.ticker.trim().toUpperCase()];
        return w !== undefined ? { ...h, targetWeight: Math.round(w * 10) / 10 } : h;
      }),
    });
  };

  const handleRefreshLivePrices = async () => {
    setRefreshingPrices(true);
    setLiveStatus(null);
    const tickers = portfolio.holdings.map((h) => h.ticker);
    const quotes = await fetchLiveQuotesBatch(tickers, { forceRefresh: true });
    const updatedCount = Object.keys(quotes).length;
    if (updatedCount > 0) {
      onChange({
        ...portfolio,
        holdings: portfolio.holdings.map((h) => {
          const q = quotes[h.ticker.trim().toUpperCase()];
          return q ? { ...h, currentPrice: q.price, name: q.name || h.name } : h;
        }),
      });
      setLiveStatus(`Updated ${updatedCount} live prices ✓`);
    } else {
      setLiveStatus("Offline — using baseline prices");
    }
    setRefreshingPrices(false);
  };
  const updateHolding = (id: string, patch: Partial<Holding>) => {
    onChange({
      ...portfolio,
      holdings: portfolio.holdings.map((h) => (h.id === id ? { ...h, ...patch } : h)),
    });
  };

  const addHolding = () => {
    const newHolding: Holding = {
      id: `h-${Date.now()}`,
      ticker: "VOO",
      name: "Vanguard S&P 500 ETF",
      assetClass: "US Equity",
      accountType: "Taxable",
      shares: 10,
      costBasisPerShare: 500,
      targetWeight: 10,
      daysHeld: 365,
      zakatCategory: "long_term_equity",
      zakatRatio: 0.3,
    };
    onChange({ ...portfolio, holdings: [...portfolio.holdings, newHolding] });
  };

  const removeHolding = (id: string) => {
    if (portfolio.holdings.length <= 1) return;
    onChange({ ...portfolio, holdings: portfolio.holdings.filter((h) => h.id !== id) });
  };

  const pieData = Object.entries(analysis.allocationByClass).map(([name, value]) => ({
    name,
    value,
  }));

  const driftData = analysis.holdings.map((h) => ({
    ticker: h.ticker,
    Actual: h.actualWeight,
    Target: h.targetWeight,
  }));

  const m = analysis.metrics;

  return (
    <div className="space-y-6">
      {/* Saved Portfolio Scenarios & Educational Presets */}
      <PortfolioScenariosBar
        currentPortfolio={portfolio}
        onLoadScenario={(next) => onChange(next)}
      />

      {/* Risk & Return KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <p className="text-[11px] uppercase text-slate-400">Expected Return</p>
          <p className="mt-1 text-lg font-bold text-emerald-400">{m.expectedAnnualReturn}%</p>
          <p className="text-[11px] text-slate-500">Annualized forward</p>
        </div>
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <p className="text-[11px] uppercase text-slate-400">
            Volatility / Beta <InfoTip termKey="beta" />
          </p>
          <p className="mt-1 text-lg font-bold text-white">{m.annualizedVolatility}%</p>
          <p className="text-[11px] text-slate-500">Beta {m.portfolioBeta}</p>
        </div>
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <p className="text-[11px] uppercase text-slate-400">
            Sharpe / Sortino <InfoTip termKey="sharpe" />
          </p>
          <p className="mt-1 text-lg font-bold text-sky-400">
            {m.sharpeRatio} <span className="text-xs text-slate-400">/ {m.sortinoRatio}</span>
          </p>
          <p className="text-[11px] text-slate-500">Risk-adjusted</p>
        </div>
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <p className="text-[11px] uppercase text-slate-400">
            Est. Max Drawdown <InfoTip termKey="max_drawdown" />
          </p>
          <p className="mt-1 text-lg font-bold text-rose-400">{m.maxDrawdown}%</p>
          <p className="text-[11px] text-slate-500">Weighted historical</p>
        </div>
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <p className="text-[11px] uppercase text-slate-400">Div Yield / Expense</p>
          <p className="mt-1 text-lg font-bold text-white">
            {m.weightedDividendYield}%{" "}
            <span className="text-xs text-slate-400">/ {m.weightedExpenseRatio.toFixed(2)}%</span>
          </p>
          <p className="text-[11px] text-slate-500">Income vs. fees</p>
        </div>
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-3.5">
          <p className="text-[11px] uppercase text-slate-400">
            HHI Concentration <InfoTip termKey="hhi" />
          </p>
          <p className="mt-1 text-lg font-bold text-amber-300">{m.herfindahlIndex.toFixed(3)}</p>
          <p className="text-[11px] text-slate-500">
            {m.herfindahlIndex < 0.2 ? "Well diversified" : m.herfindahlIndex < 0.35 ? "Moderate" : "Concentrated"}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-slate-200">Allocation by Asset Class</h3>
          <div className="mt-3 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={55}
                  outerRadius={90}
                  paddingAngle={2}
                >
                  {pieData.map((entry, idx) => (
                    <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v: number) => `${v.toFixed(1)}%`}
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 flex flex-wrap gap-3 text-xs text-slate-300">
            {pieData.map((d, i) => (
              <span key={d.name} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }}
                />
                {d.name}: <strong>{d.value.toFixed(1)}%</strong>
              </span>
            ))}
          </div>
        </div>

        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-slate-200">Actual vs. Target Weights (%)</h3>
          <div className="mt-3 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={driftData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="ticker" stroke="#94a3b8" fontSize={12} />
                <YAxis stroke="#94a3b8" fontSize={12} tickFormatter={(v) => `${v}%`} />
                <Tooltip
                  formatter={(v: number) => `${v.toFixed(1)}%`}
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                />
                <Bar dataKey="Actual" fill="#10b981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Target" fill="#38bdf8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Holdings Editor Table */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-200">Portfolio Holdings</h3>
            <p className="text-xs text-slate-400">
              Edit shares, cost basis, target weights, or import CSV from Fidelity, Vanguard, Schwab, Robinhood, E*TRADE, or IBKR.
            </p>
            {importMsg && (
              <p className="mt-1 text-xs font-medium text-purple-300">{importMsg}</p>
            )}
          </div>
          <div className="no-print flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-300">
              Deploy Cash ($)
              <input
                type="number"
                min={0}
                step={500}
                value={portfolio.cashContribution}
                onChange={(e) =>
                  onChange({ ...portfolio, cashContribution: Math.max(Number(e.target.value) || 0, 0) })
                }
                className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-300">
              Drift Band (%)
              <input
                type="number"
                min={0.5}
                max={20}
                step={0.5}
                value={portfolio.driftThresholdPct}
                onChange={(e) =>
                  onChange({
                    ...portfolio,
                    driftThresholdPct: Math.min(Math.max(Number(e.target.value) || 2, 0.5), 20),
                  })
                }
                className="w-16 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
              />
            </label>
            <button
              type="button"
              onClick={() => csvInputRef.current?.click()}
              title="Import CSV from Fidelity, Vanguard, Schwab, Robinhood, E*TRADE, or IBKR"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-1.5 text-xs font-medium text-purple-300 hover:bg-purple-500/20"
            >
              <Upload className="h-3.5 w-3.5" />
              Import Brokerage CSV
            </button>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleImportBrokerageCsv}
              className="hidden"
            />
            <button
              type="button"
              onClick={handleRefreshLivePrices}
              disabled={refreshingPrices}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshingPrices ? "animate-spin" : ""}`} />
              {refreshingPrices ? "Syncing..." : liveStatus || "Live Prices"}
            </button>
            <button
              type="button"
              onClick={addHolding}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <Plus className="h-3.5 w-3.5" /> Add Holding
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-2">Ticker</th>
                <th className="py-2 pr-2">Asset Class</th>
                <th className="py-2 pr-2">Account</th>
                <th className="py-2 pr-2">Shares</th>
                <th className="py-2 pr-2">Cost Basis</th>
                <th className="py-2 pr-2">Price</th>
                <th className="py-2 pr-2">Value</th>
                <th className="py-2 pr-2">Gain/Loss</th>
                <th className="py-2 pr-2">Target %</th>
                <th className="py-2 pr-2">Zakat Tag</th>
                <th className="no-print py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-200">
              {portfolio.holdings.map((h) => {
                const analyzed = analysis.holdings.find((a) => a.id === h.id);
                return (
                  <tr key={h.id}>
                    <td className="py-2 pr-2">
                      <div className="flex items-center gap-1">
                        <input
                          value={h.ticker}
                          onChange={(e) =>
                            updateHolding(h.id, { ticker: e.target.value.toUpperCase() })
                          }
                          className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-semibold text-white"
                        />
                        <button
                          type="button"
                          title={`Open ${h.ticker} in Stock Growth Forecast`}
                          onClick={() => onSelectTickerForGrowth(h.ticker)}
                          className="no-print rounded px-1 py-0.5 text-[10px] text-sky-400 hover:bg-sky-500/15"
                        >
                          ↗
                        </button>
                      </div>
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        value={h.assetClass}
                        onChange={(e) =>
                          updateHolding(h.id, { assetClass: e.target.value as AssetClass })
                        }
                        className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-200"
                      >
                        {ASSET_CLASSES.map((ac) => (
                          <option key={ac} value={ac}>
                            {ac}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        value={h.accountType}
                        onChange={(e) =>
                          updateHolding(h.id, { accountType: e.target.value as AccountType })
                        }
                        className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-200"
                      >
                        {ACCOUNT_TYPES.map((at) => (
                          <option key={at} value={at}>
                            {at}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="number"
                        min={0}
                        step="1"
                        value={h.shares}
                        onChange={(e) =>
                          updateHolding(h.id, { shares: Math.max(Number(e.target.value) || 0, 0) })
                        }
                        className="w-20 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-white"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        value={h.costBasisPerShare}
                        onChange={(e) =>
                          updateHolding(h.id, {
                            costBasisPerShare: Math.max(Number(e.target.value) || 0, 0),
                          })
                        }
                        className="w-20 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-white"
                      />
                    </td>
                    <td className="py-2 pr-2 font-mono text-slate-300">
                      ${(analyzed?.price ?? h.currentPrice ?? 0).toFixed(2)}
                    </td>
                    <td className="py-2 pr-2 font-semibold text-white">
                      {fmtCurrency(analyzed?.marketValue ?? 0)}
                    </td>
                    <td
                      className={`py-2 pr-2 font-medium ${
                        (analyzed?.unrealizedGainLoss ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {fmtPct(analyzed?.unrealizedGainLossPct ?? 0, 1)}
                    </td>
                    <td className="py-2 pr-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="1"
                        value={h.targetWeight}
                        onChange={(e) =>
                          updateHolding(h.id, {
                            targetWeight: Math.min(Math.max(Number(e.target.value) || 0, 0), 100),
                          })
                        }
                        className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-white"
                      />
                    </td>
                    <td className="py-2 pr-2">
                      <select
                        value={h.zakatCategory}
                        onChange={(e) =>
                          updateHolding(h.id, {
                            zakatCategory: e.target.value as ZakatCategory,
                            zakatRatio: undefined,
                          })
                        }
                        className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-200"
                      >
                        {ZAKAT_CATEGORIES.map((zc) => (
                          <option key={zc.value} value={zc.value}>
                            {zc.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="no-print py-2">
                      <button
                        type="button"
                        onClick={() => removeHolding(h.id)}
                        disabled={portfolio.holdings.length <= 1}
                        className="rounded p-1 text-slate-500 hover:bg-rose-500/15 hover:text-rose-400 disabled:opacity-30"
                        aria-label={`Remove ${h.ticker}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rebalance Action Plan */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="text-sm font-semibold text-slate-200">
          Drift-Based Rebalancing Action Plan
        </h3>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-3">Ticker</th>
                <th className="py-2 pr-3">Action</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Est. Shares</th>
                <th className="py-2 pr-3">Current → Target</th>
                <th className="py-2">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-200">
              {analysis.rebalanceTrades.map((t) => (
                <tr key={t.ticker}>
                  <td className="py-2 pr-3 font-semibold text-white">{t.ticker}</td>
                  <td className="py-2 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        t.action === "BUY"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : t.action === "SELL"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {t.action}
                    </span>
                  </td>
                  <td className="py-2 pr-3 font-semibold">
                    {t.dollarAmount > 0 ? fmtCurrency(t.dollarAmount) : "—"}
                  </td>
                  <td className="py-2 pr-3">
                    {t.estimatedShares > 0 ? t.estimatedShares.toFixed(2) : "—"}
                  </td>
                  <td className="py-2 pr-3">
                    {t.currentWeight.toFixed(1)}% → {t.targetWeight.toFixed(1)}% (
                    {fmtPct(t.driftPct, 1)})
                  </td>
                  <td className="py-2 text-slate-400">{t.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Correlation Heatmap & 1-Click Portfolio Optimizer */}
      {optimization.tickers.length >= 2 && (
        <div className="print-card space-y-5 rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-1.5 text-sm font-semibold text-white">
                <Sparkles className="h-4 w-4 text-emerald-400" />
                Portfolio Optimizer &amp; Empirical Correlation Matrix
              </h3>
              <p className="text-xs text-slate-400">
                Optimize target weights using {optimization.dataSource} (Rf = {(portfolio.riskFreeRate * 100).toFixed(2)}%).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {optimization.strategies.map((s) => (
              <div
                key={s.id}
                className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-950/70 p-4"
              >
                <div>
                  <h4 className="text-xs font-bold text-white">{s.label}</h4>
                  <p className="mt-1 text-[11px] text-slate-400">{s.description}</p>
                  <div className="mt-3 flex gap-3 text-xs">
                    <span className="text-emerald-400 font-semibold">{s.expectedReturnPct}% ret</span>
                    <span className="text-slate-300">{s.volatilityPct}% vol</span>
                    <span className="text-sky-400 font-semibold">Sharpe {s.sharpeRatio}</span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
                    {Object.entries(s.weights).map(([tk, w]) => (
                      <span
                        key={tk}
                        className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-slate-300"
                      >
                        {tk} {w.toFixed(0)}%
                      </span>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => applyOptimizedWeights(s.weights)}
                  className="no-print mt-3 w-full rounded-lg border border-emerald-500/30 bg-emerald-500/10 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
                >
                  Apply as Target Weights
                </button>
              </div>
            ))}
          </div>

          {/* Correlation Matrix Heatmap */}
          <div className="overflow-x-auto">
            <p className="mb-2 text-xs font-medium text-slate-300">
              Pairwise Return Correlation Heatmap (−1.0 diversifier → +1.0 overlap)
            </p>
            <table className="w-full border-collapse text-center text-[11px] font-mono">
              <thead>
                <tr>
                  <th className="p-1.5 text-left text-slate-400">Ticker</th>
                  {optimization.tickers.map((t) => (
                    <th key={t} className="p-1.5 text-slate-300">
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {optimization.tickers.map((rowT, i) => (
                  <tr key={rowT}>
                    <td className="p-1.5 text-left font-bold text-slate-200">{rowT}</td>
                    {optimization.correlationMatrix[i].map((val, j) => {
                      const bg =
                        i === j
                          ? "bg-slate-800 text-slate-400"
                          : val >= 0.75
                          ? "bg-rose-500/25 text-rose-200"
                          : val >= 0.4
                          ? "bg-amber-500/20 text-amber-200"
                          : "bg-emerald-500/20 text-emerald-200";
                      return (
                        <td key={`${rowT}-${optimization.tickers[j]}`} className="p-1">
                          <span className={`block rounded py-1 ${bg}`}>{val.toFixed(2)}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Portfolio-Level 5-Pillar Snowflake (Simply Wall St-Style) */}
      {analysis.holdings.length > 0 && (
        <PortfolioSnowflakeCard
          holdings={analysis.holdings.map((h) => ({
            ticker: h.ticker,
            marketValue: h.marketValue,
          }))}
          onSelectTicker={onSelectTickerForGrowth}
        />
      )}
    </div>
  );
}
