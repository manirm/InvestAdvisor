import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { fetchMacroSnapshot, type MacroSnapshot } from "@/lib/market/liveMarket";
import { fmtPct } from "@/lib/format";

interface MacroBarProps {
  onApplyRiskFreeRate?: (rateDecimal: number) => void;
}

export function MacroBar({ onApplyRiskFreeRate }: MacroBarProps) {
  const [macro, setMacro] = useState<MacroSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async (forceRefresh = false) => {
    setLoading(true);
    const data = await fetchMacroSnapshot({ forceRefresh });
    if (data) setMacro(data);
    setLoading(false);
  };

  useEffect(() => {
    load(false);
  }, []);

  if (!macro) return null;

  const regimeColor =
    macro.vixRegime === "Calm"
      ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
      : macro.vixRegime === "Normal"
      ? "bg-sky-500/15 text-sky-300 border-sky-500/30"
      : macro.vixRegime === "Elevated"
      ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
      : "bg-rose-500/15 text-rose-300 border-rose-500/30";

  return (
    <div className="no-print border-b border-slate-800/70 bg-slate-950/90">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 overflow-x-auto px-4 py-2 text-[11px] sm:px-6 no-scrollbar">
        <div className="flex items-center gap-3 whitespace-nowrap">
          <span className={`rounded-full border px-2 py-0.5 font-semibold ${regimeColor}`}>
            VIX Regime: {macro.vixRegime}
          </span>
          {macro.indices.map((idx) => (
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
          {onApplyRiskFreeRate && (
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
            title="Refresh live macro indices"
            className="rounded-md p-1 text-slate-400 hover:text-white disabled:opacity-40"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>
    </div>
  );
}
