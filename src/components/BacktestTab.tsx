import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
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
import { runBacktest } from "@/lib/finance/backtest";
import { fetchLiveHistory } from "@/lib/market/liveMarket";
import { fmtCurrency, fmtPct } from "@/lib/format";
import type { BacktestInput, PortfolioConfig } from "@/types/finance";

interface BacktestTabProps {
  portfolio: PortfolioConfig;
}

export function BacktestTab({ portfolio }: BacktestTabProps) {
  const [benchmark, setBenchmark] = useState<BacktestInput["benchmark"]>("SPY");
  const [years, setYears] = useState(5);
  const [initialCapital, setInitialCapital] = useState(100000);
  const [rebalanceFrequency, setRebalanceFrequency] =
    useState<BacktestInput["rebalanceFrequency"]>("quarterly");
  const [liveHistory, setLiveHistory] = useState<Record<string, Record<string, number>> | null>(
    null
  );
  const [loadingLive, setLoadingLive] = useState(false);

  const tickersKey = useMemo(() => {
    const benchTickers = benchmark === "60/40" ? ["SPY", "AGG"] : [benchmark];
    return Array.from(
      new Set([...portfolio.holdings.map((h) => h.ticker.toUpperCase()), ...benchTickers])
    )
      .sort()
      .join(",");
  }, [portfolio.holdings, benchmark]);

  const loadHistory = async (forceRefresh = false) => {
    setLoadingLive(true);
    const res = await fetchLiveHistory(tickersKey.split(","), years, { forceRefresh });
    setLiveHistory(res?.seriesByTicker ?? null);
    setLoadingLive(false);
  };

  useEffect(() => {
    loadHistory(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickersKey, years]);

  const result = useMemo(
    () =>
      runBacktest({
        allocations: portfolio.holdings.map((h) => ({
          ticker: h.ticker,
          weight: h.targetWeight > 0 ? h.targetWeight : 10,
        })),
        benchmark,
        years,
        initialCapital,
        rebalanceFrequency,
        seed: 101,
        liveHistory,
      }),
    [portfolio.holdings, benchmark, years, initialCapital, rebalanceFrequency, liveHistory]
  );

  const p = result.portfolioSummary;
  const b = result.benchmarkSummary;

  return (
    <div className="space-y-6">
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Strategy Backtester vs. Benchmark</h3>
            <p className="text-xs text-slate-400">
              Compares your target portfolio allocation against SPY, AGG, or a classic 60/40 portfolio.
            </p>
          </div>
          <div className="no-print flex items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                result.dataSource.includes("Yahoo Finance")
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-slate-800 text-slate-400"
              }`}
            >
              {loadingLive
                ? "Loading Yahoo History..."
                : result.dataSource.includes("Yahoo Finance")
                ? "🟢 Yahoo Finance Live History"
                : "Offline Factor Fallback"}
            </span>
            <button
              type="button"
              onClick={() => loadHistory(true)}
              disabled={loadingLive}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 hover:border-emerald-500/40 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingLive ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="text-xs text-slate-300">
            Benchmark
            <select
              value={benchmark}
              onChange={(e) => setBenchmark(e.target.value as BacktestInput["benchmark"])}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            >
              <option value="SPY">SPY (S&amp;P 500)</option>
              <option value="60/40">60/40 Balanced</option>
              <option value="AGG">AGG (US Bonds)</option>
            </select>
          </label>
          <label className="text-xs text-slate-300">
            Horizon (Years)
            <input
              type="number"
              min={1}
              max={20}
              value={years}
              onChange={(e) => setYears(Math.min(Math.max(Number(e.target.value) || 10, 1), 20))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Initial Capital ($)
            <input
              type="number"
              step={5000}
              value={initialCapital}
              onChange={(e) => setInitialCapital(Math.max(Number(e.target.value) || 100000, 1000))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Rebalance Frequency
            <select
              value={rebalanceFrequency}
              onChange={(e) =>
                setRebalanceFrequency(e.target.value as BacktestInput["rebalanceFrequency"])
              }
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            >
              <option value="none">Buy &amp; Hold (None)</option>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
            </select>
          </label>
        </div>
      </div>

      {/* Comparison Table */}
      <div className="print-card overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 uppercase text-slate-400">
            <tr>
              <th className="py-2 pr-4">Strategy</th>
              <th className="py-2 pr-4">Final Value</th>
              <th className="py-2 pr-4">Total Return</th>
              <th className="py-2 pr-4">CAGR</th>
              <th className="py-2 pr-4">Volatility</th>
              <th className="py-2 pr-4">Sharpe</th>
              <th className="py-2 pr-4">Sortino</th>
              <th className="py-2">Max Drawdown</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-slate-200">
            <tr>
              <td className="py-2.5 pr-4 font-semibold text-emerald-400">Your Portfolio</td>
              <td className="py-2.5 pr-4 font-bold text-white">{fmtCurrency(p.finalValue)}</td>
              <td className="py-2.5 pr-4">{fmtPct(p.totalReturn, 1)}</td>
              <td className="py-2.5 pr-4 font-semibold">{fmtPct(p.cagr, 1)}</td>
              <td className="py-2.5 pr-4">{p.volatility.toFixed(1)}%</td>
              <td className="py-2.5 pr-4">{p.sharpeRatio.toFixed(2)}</td>
              <td className="py-2.5 pr-4">{p.sortinoRatio.toFixed(2)}</td>
              <td className="py-2.5 text-rose-400">{p.maxDrawdown.toFixed(1)}%</td>
            </tr>
            <tr>
              <td className="py-2.5 pr-4 font-semibold text-sky-400">
                Benchmark ({result.benchmarkTicker})
              </td>
              <td className="py-2.5 pr-4 font-bold text-white">{fmtCurrency(b.finalValue)}</td>
              <td className="py-2.5 pr-4">{fmtPct(b.totalReturn, 1)}</td>
              <td className="py-2.5 pr-4 font-semibold">{fmtPct(b.cagr, 1)}</td>
              <td className="py-2.5 pr-4">{b.volatility.toFixed(1)}%</td>
              <td className="py-2.5 pr-4">{b.sharpeRatio.toFixed(2)}</td>
              <td className="py-2.5 pr-4">{b.sortinoRatio.toFixed(2)}</td>
              <td className="py-2.5 text-rose-400">{b.maxDrawdown.toFixed(1)}%</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-slate-200">Cumulative Growth ($)</h3>
          <div className="mt-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={result.series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} minTickGap={30} />
                <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={(v) => fmtCurrency(v, true)} />
                <Tooltip
                  formatter={(v: number) => fmtCurrency(v)}
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                />
                <Line type="monotone" dataKey="portfolioValue" stroke="#10b981" strokeWidth={2.5} dot={false} name="Portfolio" />
                <Line type="monotone" dataKey="benchmarkValue" stroke="#38bdf8" strokeWidth={2} dot={false} name={result.benchmarkTicker} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-slate-200">Drawdown Profile (%)</h3>
          <div className="mt-4 h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={result.series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} minTickGap={30} />
                <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={(v) => `${v}%`} />
                <Tooltip
                  formatter={(v: number) => `${v.toFixed(1)}%`}
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
                />
                <Area type="monotone" dataKey="portfolioDrawdown" stroke="#10b981" fill="#10b981" fillOpacity={0.15} name="Portfolio DD" />
                <Area type="monotone" dataKey="benchmarkDrawdown" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.12} name={`${result.benchmarkTicker} DD`} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
