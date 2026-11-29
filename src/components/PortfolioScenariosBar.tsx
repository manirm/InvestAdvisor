import { useEffect, useState } from "react";
import { BookmarkPlus, Check, FolderOpen, Layers, Trash2 } from "lucide-react";
import { createSamplePortfolio } from "@/lib/data/marketCatalog";
import { fmtCurrency } from "@/lib/format";
import type { PortfolioConfig } from "@/types/finance";

const STORAGE_KEY = "familyhub_invest_advisor_scenarios_v1";

export interface SavedPortfolioScenario {
  id: string;
  name: string;
  note: string;
  isPreset: boolean;
  savedAt: string;
  portfolio: PortfolioConfig;
}

const BUILTIN_PRESETS: SavedPortfolioScenario[] = [
  {
    id: "preset-demo",
    name: "Initial Demo Portfolio",
    note: "Default diversified multi-account starter portfolio.",
    isPreset: true,
    savedAt: "2026-01-01T00:00:00Z",
    portfolio: createSamplePortfolio(),
  },
  {
    id: "preset-halal-growth",
    name: "Halal Core Growth (SPUS / HLAL / UMMA)",
    note: "100% Shariah-compliant long-term growth across US & International Islamic ETFs + Sukuk.",
    isPreset: true,
    savedAt: "2026-01-01T00:00:00Z",
    portfolio: {
      name: "Halal Core Growth",
      cashContribution: 2500,
      riskFreeRate: 0.042,
      driftThresholdPct: 2.0,
      holdings: [
        { id: "hg-1", ticker: "SPUS", name: "SP Funds S&P 500 Sharia ETF", assetClass: "US Equity", accountType: "Taxable", shares: 800, costBasisPerShare: 38, targetWeight: 45, daysHeld: 400, zakatCategory: "long_term_equity", zakatRatio: 0.3 },
        { id: "hg-2", ticker: "HLAL", name: "Wahed FTSE USA Shariah ETF", assetClass: "US Equity", accountType: "Roth", shares: 500, costBasisPerShare: 48, targetWeight: 25, daysHeld: 400, zakatCategory: "long_term_equity", zakatRatio: 0.3 },
        { id: "hg-3", ticker: "UMMA", name: "Wahed DJ Islamic World ETF", assetClass: "International Equity", accountType: "Taxable", shares: 550, costBasisPerShare: 25, targetWeight: 15, daysHeld: 400, zakatCategory: "long_term_equity", zakatRatio: 0.3 },
        { id: "hg-4", ticker: "SPSK", name: "SP Funds Global Sukuk ETF", assetClass: "Fixed Income", accountType: "Tax-Deferred", shares: 550, costBasisPerShare: 18, targetWeight: 10, daysHeld: 400, zakatCategory: "cash_equivalent", zakatRatio: 1.0 },
        { id: "hg-5", ticker: "GLD", name: "SPDR Gold Shares", assetClass: "Commodities", accountType: "Taxable", shares: 20, costBasisPerShare: 235, targetWeight: 5, daysHeld: 400, zakatCategory: "gold_silver", zakatRatio: 1.0 },
      ],
    },
  },
  {
    id: "preset-halal-income",
    name: "Halal Income & Defense (Sukuk + REIT + Gold)",
    note: "Lower-volatility Shariah income allocation emphasizing Sukuk, Halal REITs, and Gold.",
    isPreset: true,
    savedAt: "2026-01-01T00:00:00Z",
    portfolio: {
      name: "Halal Income & Defense",
      cashContribution: 1500,
      riskFreeRate: 0.042,
      driftThresholdPct: 2.0,
      holdings: [
        { id: "hi-1", ticker: "SPUS", name: "SP Funds S&P 500 Sharia ETF", assetClass: "US Equity", accountType: "Taxable", shares: 550, costBasisPerShare: 38, targetWeight: 35, daysHeld: 400, zakatCategory: "long_term_equity", zakatRatio: 0.3 },
        { id: "hi-2", ticker: "SPSK", name: "SP Funds Global Sukuk ETF", assetClass: "Fixed Income", accountType: "Roth", shares: 1400, costBasisPerShare: 18, targetWeight: 35, daysHeld: 400, zakatCategory: "cash_equivalent", zakatRatio: 1.0 },
        { id: "hi-3", ticker: "SPRE", name: "SP Funds S&P Global REIT Sharia ETF", assetClass: "Real Estate", accountType: "Roth", shares: 500, costBasisPerShare: 20, targetWeight: 15, daysHeld: 400, zakatCategory: "long_term_equity", zakatRatio: 0.3 },
        { id: "hi-4", ticker: "GLD", name: "SPDR Gold Shares", assetClass: "Commodities", accountType: "Taxable", shares: 45, costBasisPerShare: 235, targetWeight: 15, daysHeld: 400, zakatCategory: "gold_silver", zakatRatio: 1.0 },
      ],
    },
  },
];

function summarize(p: PortfolioConfig) {
  let estVal = 0;
  let equityVal = 0;
  let incomeVal = 0;
  let topTicker = "—";
  let topVal = -1;
  for (const h of p.holdings) {
    const px = h.currentPrice ?? h.costBasisPerShare ?? 0;
    const v = h.shares * px;
    estVal += v;
    if (h.assetClass.includes("Equity")) equityVal += v;
    if (h.assetClass === "Fixed Income" || h.assetClass === "Cash") incomeVal += v;
    if (v > topVal) {
      topVal = v;
      topTicker = h.ticker;
    }
  }
  const eqPct = estVal > 0 ? Math.round((equityVal / estVal) * 100) : 0;
  const incPct = estVal > 0 ? Math.round((incomeVal / estVal) * 100) : 0;
  return { estVal, eqPct, incPct, topTicker, count: p.holdings.length };
}

interface PortfolioScenariosBarProps {
  currentPortfolio: PortfolioConfig;
  onLoadScenario: (portfolio: PortfolioConfig) => void;
}

export function PortfolioScenariosBar({
  currentPortfolio,
  onLoadScenario,
}: PortfolioScenariosBarProps) {
  const [custom, setCustom] = useState<SavedPortfolioScenario[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [showSave, setShowSave] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setCustom(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  const persist = (next: SavedPortfolioScenario[]) => {
    setCustom(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleSave = () => {
    const cleanName = nameInput.trim() || currentPortfolio.name || "My Portfolio Scenario";
    const entry: SavedPortfolioScenario = {
      id: `sc-${Date.now()}`,
      name: cleanName,
      note: noteInput.trim(),
      isPreset: false,
      savedAt: new Date().toISOString(),
      portfolio: { ...currentPortfolio, name: cleanName },
    };
    const next = [entry, ...custom.filter((s) => s.name.toLowerCase() !== cleanName.toLowerCase())].slice(0, 30);
    persist(next);
    setActiveId(entry.id);
    setNameInput("");
    setNoteInput("");
    setShowSave(false);
    setStatusMsg(`Saved scenario "${cleanName}"`);
    setTimeout(() => setStatusMsg(null), 3500);
  };

  const handleLoad = (sc: SavedPortfolioScenario) => {
    setActiveId(sc.id);
    onLoadScenario({
      ...sc.portfolio,
      riskFreeRate: sc.portfolio.riskFreeRate ?? currentPortfolio.riskFreeRate ?? 0.042,
    });
    setStatusMsg(`Loaded "${sc.name}"`);
    setTimeout(() => setStatusMsg(null), 3000);
  };

  const handleDelete = (sc: SavedPortfolioScenario) => {
    if (sc.isPreset) return;
    persist(custom.filter((x) => x.id !== sc.id));
    if (activeId === sc.id) setActiveId("");
  };

  const allScenarios = [...custom, ...BUILTIN_PRESETS];

  return (
    <div className="print-card rounded-xl border border-sky-500/25 bg-slate-900/80 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <FolderOpen className="h-4 w-4 text-sky-400" />
            Portfolio Scenarios &amp; Educational Presets
          </h3>
          <p className="mt-0.5 text-xs text-slate-400">
            Save, reload, and compare different portfolio variations (Demo, Halal Wizard, Brokerage CSV uploads, or custom strategies).
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setShowSave((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500"
          >
            <BookmarkPlus className="h-3.5 w-3.5" />
            Save Current as Scenario
          </button>
          <button
            type="button"
            onClick={() => setShowCompare((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-semibold text-slate-200 hover:border-sky-500/50"
          >
            <Layers className="h-3.5 w-3.5 text-emerald-400" />
            {showCompare ? "Hide Comparison" : `Compare (${allScenarios.length})`}
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-emerald-300">
          <Check className="h-3.5 w-3.5" /> {statusMsg}
        </div>
      )}

      {showSave && (
        <div className="no-print mt-3 flex flex-wrap items-end gap-2 rounded-lg border border-slate-800 bg-slate-950/80 p-3 text-xs">
          <div className="min-w-[200px] flex-1">
            <label className="block text-[10px] uppercase text-slate-400">Scenario Name</label>
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder='e.g. "My Fidelity 401k + Roth" or "Halal Wizard Growth"'
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div className="min-w-[200px] flex-1">
            <label className="block text-[10px] uppercase text-slate-400">Note (Optional)</label>
            <input
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="e.g. Uploaded from Fidelity before rebalancing"
              className="mt-1 w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-md bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
          >
            Save Snapshot
          </button>
        </div>
      )}

      <div className="no-print mt-3 flex flex-wrap items-center gap-1.5 text-xs">
        {custom.map((sc) => (
          <div
            key={sc.id}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 transition ${
              activeId === sc.id
                ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                : "border-slate-700 bg-slate-950/70 text-slate-200 hover:border-sky-500/40"
            }`}
          >
            <button
              type="button"
              onClick={() => handleLoad(sc)}
              className="font-medium"
              title={sc.note || `Load ${sc.name}`}
            >
              {sc.name}
            </button>
            <button
              type="button"
              onClick={() => handleDelete(sc)}
              title="Delete saved scenario"
              className="ml-1 text-slate-500 hover:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
        {BUILTIN_PRESETS.map((sc) => (
          <button
            key={sc.id}
            type="button"
            onClick={() => handleLoad(sc)}
            title={sc.note}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 transition ${
              activeId === sc.id
                ? "border-sky-500/60 bg-sky-500/15 text-sky-200"
                : "border-slate-800 bg-slate-950/50 text-slate-300 hover:border-sky-500/40 hover:text-white"
            }`}
          >
            <span className="rounded bg-sky-500/15 px-1 text-[9px] font-bold uppercase text-sky-300">
              Preset
            </span>
            {sc.name}
          </button>
        ))}
      </div>

      {showCompare && allScenarios.length > 0 && (
        <div className="mt-4 overflow-x-auto border-t border-slate-800 pt-3">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
              <tr>
                <th className="py-1.5 pr-3">Scenario</th>
                <th className="py-1.5 pr-3">Type</th>
                <th className="py-1.5 pr-3 text-right">Holdings</th>
                <th className="py-1.5 pr-3 text-right">Est. Basis / Value</th>
                <th className="py-1.5 pr-3 text-right">Equity / Fixed</th>
                <th className="py-1.5 pr-3">Top Holding</th>
                <th className="py-1.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-200">
              {allScenarios.map((sc) => {
                const s = summarize(sc.portfolio);
                return (
                  <tr key={sc.id} className="hover:bg-slate-800/30">
                    <td className="py-2 pr-3">
                      <div className="font-semibold text-white">{sc.name}</div>
                      {sc.note && <div className="text-[10px] text-slate-400">{sc.note}</div>}
                    </td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          sc.isPreset
                            ? "bg-sky-500/15 text-sky-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {sc.isPreset ? "Preset" : "Saved"}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-right font-mono">{s.count}</td>
                    <td className="py-2 pr-3 text-right font-mono">{fmtCurrency(s.estVal)}</td>
                    <td className="py-2 pr-3 text-right font-mono">
                      {s.eqPct}% / {s.incPct}%
                    </td>
                    <td className="py-2 pr-3 font-mono font-semibold text-emerald-300">
                      {s.topTicker}
                    </td>
                    <td className="py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleLoad(sc)}
                        className="rounded bg-sky-600/80 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-sky-500"
                      >
                        Load
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
