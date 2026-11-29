import { useMemo, useState } from "react";
import { AlertTriangle, RefreshCw, Sparkles } from "lucide-react";
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { fetchStockIntel, type StockIntelResponse } from "@/lib/market/liveMarket";

interface HoldingWeight {
  ticker: string;
  marketValue: number;
}

interface PortfolioSnowflakeCardProps {
  holdings: HoldingWeight[];
  onSelectTicker?: (ticker: string) => void;
}

export function PortfolioSnowflakeCard({ holdings, onSelectTicker }: PortfolioSnowflakeCardProps) {
  const [intelMap, setIntelMap] = useState<Record<string, StockIntelResponse>>({});
  const [loading, setLoading] = useState(false);
  const [loadedOnce, setLoadedOnce] = useState(false);

  const topHoldings = useMemo(() => {
    const agg = new Map<string, number>();
    for (const h of holdings) {
      const sym = h.ticker.trim().toUpperCase();
      if (!sym || h.marketValue <= 0) continue;
      agg.set(sym, (agg.get(sym) || 0) + h.marketValue);
    }
    return Array.from(agg.entries())
      .map(([ticker, marketValue]) => ({ ticker, marketValue }))
      .sort((a, b) => b.marketValue - a.marketValue)
      .slice(0, 8);
  }, [holdings]);

  const runAnalysis = async (refresh = false) => {
    if (topHoldings.length === 0) return;
    setLoading(true);
    try {
      const settled = await Promise.allSettled(
        topHoldings.map(async (h) => ({
          ticker: h.ticker,
          data: await fetchStockIntel(h.ticker, refresh),
        }))
      );
      const next: Record<string, StockIntelResponse> = {};
      for (const r of settled) {
        if (r.status === "fulfilled" && r.value.data?.snowflake) {
          next[r.value.ticker] = r.value.data;
        }
      }
      setIntelMap(next);
      setLoadedOnce(true);
    } finally {
      setLoading(false);
    }
  };

  const summary = useMemo(() => {
    const scored = topHoldings
      .map((h) => ({ ...h, intel: intelMap[h.ticker] }))
      .filter((x) => x.intel?.snowflake);
    if (scored.length === 0) return null;

    const totalVal = scored.reduce((s, x) => s + x.marketValue, 0) || 1;
    const wAvg = (fn: (sf: NonNullable<StockIntelResponse["snowflake"]>) => number) =>
      Number(
        scored
          .reduce((s, x) => s + fn(x.intel!.snowflake!) * (x.marketValue / totalVal), 0)
          .toFixed(1)
      );

    const value = wAvg((sf) => sf.value);
    const future = wAvg((sf) => sf.future);
    const past = wAvg((sf) => sf.past);
    const health = wAvg((sf) => sf.health);
    const dividend = wAvg((sf) => sf.dividend);
    const total = Number((value + future + past + health + dividend).toFixed(1));
    const color: "emerald" | "amber" | "rose" =
      total >= 18 ? "emerald" : total >= 11 ? "amber" : "rose";

    const pillars = [
      { pillar: "Value", score: value },
      { pillar: "Future", score: future },
      { pillar: "Past", score: past },
      { pillar: "Health", score: health },
      { pillar: "Dividend", score: dividend },
    ];
    const sorted = [...pillars].sort((a, b) => b.score - a.score);

    const risks: Array<{ ticker: string; text: string }> = [];
    for (const item of scored) {
      for (const r of item.intel?.risks || []) {
        if (risks.length < 6) risks.push({ ticker: item.ticker, text: r });
      }
    }

    return {
      pillars,
      total,
      color,
      strongest: sorted[0],
      weakest: sorted[sorted.length - 1],
      scored,
      risks,
    };
  }, [topHoldings, intelMap]);

  if (topHoldings.length === 0) return null;

  const stroke =
    summary?.color === "emerald"
      ? "#10b981"
      : summary?.color === "rose"
      ? "#f43f5e"
      : "#f59e0b";

  return (
    <div className="print-card rounded-xl border border-emerald-500/25 bg-slate-900/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            Portfolio-Level 5-Pillar Snowflake (Simply Wall St-Style)
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Market-value-weighted Value, Future, Past, Health &amp; Dividend score across your top{" "}
            {topHoldings.length} holdings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => runAnalysis(loadedOnce)}
          disabled={loading}
          className="no-print inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading
            ? "Scoring Holdings..."
            : loadedOnce
            ? "Refresh Snowflake"
            : "Compute Portfolio Snowflake"}
        </button>
      </div>

      {summary ? (
        <div className="mt-4 grid grid-cols-1 items-center gap-4 lg:grid-cols-3">
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={summary.pillars} outerRadius="74%">
                <PolarGrid stroke="#334155" />
                <PolarAngleAxis dataKey="pillar" tick={{ fill: "#cbd5e1", fontSize: 11 }} />
                <PolarRadiusAxis domain={[0, 6]} tick={false} axisLine={false} />
                <Radar
                  name="Portfolio"
                  dataKey="score"
                  stroke={stroke}
                  fill={stroke}
                  fillOpacity={0.35}
                  strokeWidth={2}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: 11 }}
                  formatter={(v: number) => [`${v} / 6`, "Weighted Score"]}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  summary.color === "emerald"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : summary.color === "rose"
                    ? "bg-rose-500/15 text-rose-300"
                    : "bg-amber-500/15 text-amber-300"
                }`}
              >
                Weighted Score: {summary.total} / 30
              </span>
            </div>
            <p className="text-slate-300">
              Strongest Pillar:{" "}
              <strong className="text-emerald-300">
                {summary.strongest.pillar} ({summary.strongest.score}/6)
              </strong>
              <br />
              Weakest Pillar:{" "}
              <strong className="text-amber-300">
                {summary.weakest.pillar} ({summary.weakest.score}/6)
              </strong>
            </p>
            <div>
              <p className="text-[10px] font-semibold uppercase text-slate-400">
                Per-Holding Snowflake Scores
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {summary.scored.map((item) => {
                  const sf = item.intel!.snowflake!;
                  return (
                    <button
                      key={item.ticker}
                      type="button"
                      onClick={() => onSelectTicker?.(item.ticker)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition hover:brightness-110 ${
                        sf.color === "emerald"
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                          : sf.color === "rose"
                          ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-200"
                      }`}
                    >
                      {item.ticker}: {sf.total_score}/30
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-rose-500/20 bg-rose-950/15 p-3 text-xs">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5" /> Portfolio Risk Flags
            </p>
            {summary.risks.length > 0 ? (
              <ul className="mt-2 space-y-1.5 text-[11px] text-slate-200">
                {summary.risks.map((r, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <span className="shrink-0 rounded bg-rose-500/20 px-1 py-0.2 font-mono text-[10px] font-bold text-rose-200">
                      {r.ticker}
                    </span>
                    <span>{r.text}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[11px] text-emerald-300/80">
                No major fundamental red flags across your scored holdings.
              </p>
            )}
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-slate-400">
          Click <strong className="text-slate-200">Compute Portfolio Snowflake</strong> to aggregate
          weighted Value, Future, Past, Health &amp; Dividend scores and surface hidden portfolio
          risk flags across your holdings.
        </p>
      )}
    </div>
  );
}
