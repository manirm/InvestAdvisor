import { useMemo, useState } from "react";
import { ArrowUpRight, Search, TrendingUp } from "lucide-react";
import { runScreener } from "@/lib/finance/screener";
import { buildHalalScreenerHandoffPayload, createHandoffUrl } from "@/lib/hub/hubAdapter";
import { fmtPct } from "@/lib/format";
import type { ScreenerInput } from "@/types/finance";

interface ScreenerTabProps {
  onSelectTickerForGrowth: (ticker: string) => void;
}

export function ScreenerTab({ onSelectTickerForGrowth }: ScreenerTabProps) {
  const [assetType, setAssetType] = useState<ScreenerInput["assetType"]>("All");
  const [sortBy, setSortBy] = useState<ScreenerInput["sortBy"]>("score");
  const [searchQuery, setSearchQuery] = useState("");
  const [maxPe, setMaxPe] = useState<string>("");
  const [minDiv, setMinDiv] = useState<string>("");
  const [maxBeta, setMaxBeta] = useState<string>("");

  const items = useMemo(
    () =>
      runScreener({
        assetType,
        sortBy,
        searchQuery,
        maxPe: maxPe !== "" ? Number(maxPe) : null,
        minDividendYield: minDiv !== "" ? Number(minDiv) : null,
        maxBeta: maxBeta !== "" ? Number(maxBeta) : null,
        maxExpenseRatio: null,
      }),
    [assetType, sortBy, searchQuery, maxPe, minDiv, maxBeta]
  );

  return (
    <div className="space-y-5">
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">ETF &amp; Stock Fundamental Screener</h3>
            <p className="text-xs text-slate-400">
              Filter by valuation, yield, and risk, then launch any ticker directly into Stock Growth Forecast or HalalScreener.
            </p>
          </div>
          <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-300">
            {items.length} matches
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <label className="text-xs text-slate-300">
            Search
            <div className="relative mt-1">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ticker or sector..."
                className="w-full rounded-lg border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-2 text-xs text-white"
              />
            </div>
          </label>
          <label className="text-xs text-slate-300">
            Type
            <select
              value={assetType}
              onChange={(e) => setAssetType(e.target.value as ScreenerInput["assetType"])}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
            >
              <option value="All">All</option>
              <option value="ETF">ETFs Only</option>
              <option value="Equity">Stocks Only</option>
            </select>
          </label>
          <label className="text-xs text-slate-300">
            Max P/E
            <input
              type="number"
              placeholder="e.g. 30"
              value={maxPe}
              onChange={(e) => setMaxPe(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Min Div Yield %
            <input
              type="number"
              step="0.5"
              placeholder="e.g. 1.5"
              value={minDiv}
              onChange={(e) => setMinDiv(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Max Beta
            <input
              type="number"
              step="0.1"
              placeholder="e.g. 1.2"
              value={maxBeta}
              onChange={(e) => setMaxBeta(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Sort By
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as ScreenerInput["sortBy"])}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white"
            >
              <option value="score">Quality Score</option>
              <option value="return1y">1Y Return</option>
              <option value="sharpe">Sharpe Ratio</option>
              <option value="dividendYield">Dividend Yield</option>
              <option value="peRatio">Lowest P/E</option>
              <option value="volatility">Lowest Volatility</option>
            </select>
          </label>
        </div>
      </div>

      <div className="print-card overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/80 p-4">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 uppercase text-slate-400">
            <tr>
              <th className="py-2 pr-3">Ticker</th>
              <th className="py-2 pr-3">Name &amp; Sector</th>
              <th className="py-2 pr-3">Price</th>
              <th className="py-2 pr-3">P/E</th>
              <th className="py-2 pr-3">Div %</th>
              <th className="py-2 pr-3">Exp %</th>
              <th className="py-2 pr-3">Beta</th>
              <th className="py-2 pr-3">1Y Ret</th>
              <th className="py-2 pr-3">Sharpe</th>
              <th className="py-2 pr-3">Score</th>
              <th className="no-print py-2">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-slate-200">
            {items.map((item) => (
              <tr key={item.ticker} className="hover:bg-slate-800/30">
                <td className="py-2.5 pr-3 font-bold text-white">{item.ticker}</td>
                <td className="py-2.5 pr-3">
                  <div className="font-medium text-slate-200">{item.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {item.assetType} · {item.sector}
                  </div>
                </td>
                <td className="py-2.5 pr-3 font-mono">${item.price.toFixed(2)}</td>
                <td className="py-2.5 pr-3">{item.peRatio ? item.peRatio.toFixed(1) : "—"}</td>
                <td className="py-2.5 pr-3">{item.dividendYield.toFixed(2)}%</td>
                <td className="py-2.5 pr-3">
                  {item.expenseRatio !== null ? `${item.expenseRatio.toFixed(2)}%` : "—"}
                </td>
                <td className="py-2.5 pr-3">{item.beta.toFixed(2)}</td>
                <td
                  className={`py-2.5 pr-3 font-medium ${
                    item.return1y >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {fmtPct(item.return1y, 1)}
                </td>
                <td className="py-2.5 pr-3">{item.sharpe.toFixed(2)}</td>
                <td className="py-2.5 pr-3">
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-semibold text-emerald-300">
                    {item.score.toFixed(0)}
                  </span>
                </td>
                <td className="no-print py-2.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectTickerForGrowth(item.ticker)}
                      className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-2 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/25"
                    >
                      <TrendingUp className="h-3 w-3" /> Forecast
                    </button>
                    <a
                      href={createHandoffUrl(
                        "halal-screener",
                        buildHalalScreenerHandoffPayload([item.ticker])
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Check Shariah Compliance"
                      className="inline-flex items-center rounded-md bg-slate-800 px-1.5 py-1 text-[11px] text-slate-300 hover:text-white"
                    >
                      <ArrowUpRight className="h-3 w-3" />
                    </a>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
