import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Gauge, RefreshCw } from "lucide-react";
import {
  fetchMacroSnapshot,
  fetchMarketSentiment,
  type MacroSnapshot,
  type MarketSentimentSnapshot,
} from "@/lib/market/liveMarket";
import { fmtPct } from "@/lib/format";

interface MacroBarProps {
  onApplyRiskFreeRate?: (rateDecimal: number) => void;
  onMacroLoaded?: (macro: MacroSnapshot) => void;
  onSentimentLoaded?: (sentiment: MarketSentimentSnapshot) => void;
}

export function MacroBar({
  onApplyRiskFreeRate,
  onMacroLoaded,
  onSentimentLoaded,
}: MacroBarProps) {
  const [macro, setMacro] = useState<MacroSnapshot | null>(null);
  const [sentiment, setSentiment] = useState<MarketSentimentSnapshot | null>(null);
  const [showFactors, setShowFactors] = useState(false);
  const [loading, setLoading] = useState(false);

  const load = async (forceRefresh = false) => {
    setLoading(true);
    const [m, s] = await Promise.all([
      fetchMacroSnapshot({ forceRefresh }),
      fetchMarketSentiment({ forceRefresh }),
    ]);
    if (m) {
      setMacro(m);
      onMacroLoaded?.(m);
    }
    if (s) {
      setSentiment(s);
      onSentimentLoaded?.(s);
    }
    setLoading(false);
  };

  useEffect(() => {
    load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!macro && !sentiment) return null;

  const fgColor = !sentiment
    ? "bg-slate-800 text-slate-300 border-slate-700"
    : sentiment.score <= 25
    ? "bg-rose-500/15 text-rose-300 border-rose-500/35"
    : sentiment.score <= 44
    ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
    : sentiment.score <= 55
    ? "bg-slate-800 text-slate-200 border-slate-700"
    : sentiment.score <= 75
    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
    : "bg-sky-500/15 text-sky-300 border-sky-500/35";

  return (
    <div className="no-print border-b border-slate-800/70 bg-slate-950/90">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 overflow-x-auto px-4 py-2 text-[11px] sm:px-6 no-scrollbar">
        <div className="flex items-center gap-3 whitespace-nowrap">
          {sentiment && (
            <button
              type="button"
              onClick={() => setShowFactors((v) => !v)}
              title="Click to inspect 5-factor Market Fear & Greed breakdown"
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-semibold transition hover:brightness-110 ${fgColor}`}
            >
              <Gauge className="h-3.5 w-3.5" />
              <span>
                Fear &amp; Greed: {sentiment.score}/100 ({sentiment.label})
              </span>
              {showFactors ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          )}
          {macro?.indices.map((idx) => (
            <div key={idx.symbol} className="flex items-center gap-1.5 text-slate-300">
              <span className="font-medium text-slate-400">{idx.label}</span>
              <span className="font-mono font-semibold text-white">
                {idx.unit === "%"
                  ? `${idx.price.toFixed(2)}%`
                  : idx.unit === "$/oz"
                  ? `$${idx.price.toLocaleString()}`
                  : idx.price.toLocaleString()}
              </span>
              <span
                className={`font-mono ${
                  idx.changePct >= 0 ? "text-emerald-400" : "text-rose-400"
                }`}
              >
                {fmtPct(idx.changePct, 2)}
              </span>
            </div>
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {macro && onApplyRiskFreeRate && (
            <button
              type="button"
              onClick={() => onApplyRiskFreeRate(macro.riskFreeRatePct / 100)}
              title="Set Risk-Free Rate to live 10Y Treasury Yield (^TNX)"
              className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-sky-300 hover:border-sky-500/40"
            >
              Use {macro.riskFreeRatePct.toFixed(2)}% R<sub>f</sub>
            </button>
          )}
          <button
            type="button"
            onClick={() => load(true)}
            disabled={loading}
            title="Refresh live macro indices & Fear/Greed gauge"
            className="rounded-md p-1 text-slate-400 hover:text-white disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* Expandable 5-Factor Fear & Greed Breakdown */}
      {showFactors && sentiment && (
        <div className="border-t border-slate-800/70 bg-slate-900/70">
          <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                Market Fear &amp; Greed 5-Factor Breakdown (0 = Extreme Fear · 100 = Extreme Greed)
              </span>
              <span className="text-[11px] text-slate-400">{sentiment.dataSource}</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {sentiment.factors.map((f) => (
                <div
                  key={f.id}
                  className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium text-slate-300">{f.name}</span>
                    <span
                      className={`font-mono font-bold ${
                        f.score <= 35
                          ? "text-rose-400"
                          : f.score >= 65
                          ? "text-emerald-400"
                          : "text-amber-300"
                      }`}
                    >
                      {f.score}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full ${
                        f.score <= 35
                          ? "bg-rose-500"
                          : f.score >= 65
                          ? "bg-emerald-500"
                          : "bg-amber-400"
                      }`}
                      style={{ width: `${f.score}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">{f.detail}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
