import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  Plus,
  Trash2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  analyzeEtfOverlap,
  buildHalalDividendCalendar,
  createPurificationEntry,
  evaluateComplianceDrift,
  loadDriftState,
  loadPurificationLedger,
  saveDriftState,
  savePurificationLedger,
  type PurificationLedgerEntry,
} from "@/lib/finance/halalInsights";
import type { PortfolioShariahAudit } from "@/lib/finance/shariah";
import { fmtCurrency } from "@/lib/format";
import type { Holding } from "@/types/finance";

interface HalalInsightsPanelProps {
  holdings: Holding[];
  audit: PortfolioShariahAudit;
}

export function HalalInsightsPanel({ holdings, audit }: HalalInsightsPanelProps) {
  const [monthlyContrib, setMonthlyContrib] = useState(250);

  // Compliance Drift state
  const driftResult = useMemo(() => {
    const stored = loadDriftState();
    return evaluateComplianceDrift(audit, stored);
  }, [audit]);

  useEffect(() => {
    saveDriftState(driftResult.nextState);
  }, [driftResult.nextState]);

  // Dividend Calendar & DRIP Snowball
  const calendar = useMemo(
    () => buildHalalDividendCalendar(holdings, 10, monthlyContrib),
    [holdings, monthlyContrib]
  );

  // ETF Look-Through Overlap X-Ray
  const overlap = useMemo(() => analyzeEtfOverlap(holdings), [holdings]);

  // Dividend Purification Ledger
  const [ledger, setLedger] = useState<PurificationLedgerEntry[]>(() => loadPurificationLedger());
  const [ledgerTicker, setLedgerTicker] = useState(holdings[0]?.ticker || "HLAL");
  const [ledgerDivUsd, setLedgerDivUsd] = useState(100);
  const [ledgerImpurePct, setLedgerImpurePct] = useState(0.5);
  const [ledgerNote, setLedgerNote] = useState("");

  const handleAddLedger = () => {
    if (!ledgerTicker.trim() || ledgerDivUsd <= 0) return;
    const entry = createPurificationEntry({
      ticker: ledgerTicker,
      dividendReceivedUsd: ledgerDivUsd,
      impurePct: ledgerImpurePct,
      charityNote: ledgerNote,
    });
    const next = [entry, ...ledger];
    setLedger(next);
    savePurificationLedger(next);
    setLedgerNote("");
  };

  const handleTogglePaid = (id: string) => {
    const next = ledger.map((e) => (e.id === id ? { ...e, purified: !e.purified } : e));
    setLedger(next);
    savePurificationLedger(next);
  };

  const handleDeleteLedger = (id: string) => {
    const next = ledger.filter((e) => e.id !== id);
    setLedger(next);
    savePurificationLedger(next);
  };

  const totalOwed = ledger.reduce((s, e) => s + e.purificationOwedUsd, 0);
  const totalPaid = ledger.filter((e) => e.purified).reduce((s, e) => s + e.purificationOwedUsd, 0);

  return (
    <div className="space-y-5">
      {/* 1. Halal Dividend Income Calendar & 10-Year DRIP Snowball */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Calendar className="h-4 w-4 text-emerald-400" />
              Halal Dividend Income Calendar &amp; 10-Year DRIP Snowball
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Projected monthly cash payouts ({fmtCurrency(calendar.annualTotalUsd)}/yr ·{" "}
              {fmtCurrency(calendar.monthlyAverageUsd)}/mo avg · {calendar.weightedYieldPct}% yield).
            </p>
          </div>
          <label className="text-xs text-slate-300">
            Monthly Add ($):
            <input
              type="number"
              min={0}
              step={50}
              value={monthlyContrib}
              onChange={(e) => setMonthlyContrib(Math.max(0, Number(e.target.value) || 0))}
              className="ml-2 w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
            />
          </label>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="h-52 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <p className="mb-1 text-[11px] font-semibold text-slate-300">
              Projected Monthly Dividend Payouts ($)
            </p>
            <ResponsiveContainer width="100%" height="88%">
              <BarChart data={calendar.months}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="month" tick={{ fill: "#94a3b8", fontSize: 10 }} />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="amountUsd" name="Est. Dividends ($)" fill="#10b981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="h-52 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
            <p className="mb-1 text-[11px] font-semibold text-slate-300">
              10-Year DRIP Annual Dividend Snowball ($)
            </p>
            <ResponsiveContainer width="100%" height="88%">
              <BarChart data={calendar.dripSnowball}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis
                  dataKey="year"
                  tickFormatter={(y) => `Y${y}`}
                  tick={{ fill: "#94a3b8", fontSize: 10 }}
                />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    fontSize: 12,
                  }}
                />
                <Bar
                  dataKey="annualDividends"
                  name="Projected Annual Dividends ($)"
                  fill="#38bdf8"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* 2. ETF Look-Through Overlap & Hidden Concentration X-Ray */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Layers className="h-4 w-4 text-sky-400" />
              ETF Look-Through Overlap &amp; Hidden Concentration X-Ray
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">{overlap.summary}</p>
          </div>
          <span
            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              overlap.hasHiddenConcentration
                ? "bg-amber-500/15 text-amber-300"
                : "bg-emerald-500/15 text-emerald-300"
            }`}
          >
            Top 5 Effective Weight: {overlap.top5CombinedPct}%
          </span>
        </div>

        {overlap.exposures.length > 0 && (
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {overlap.exposures.map((ex) => (
              <div
                key={ex.ticker}
                className={`rounded-lg border p-2.5 text-xs ${
                  ex.warning
                    ? "border-amber-500/40 bg-amber-950/20"
                    : "border-slate-800 bg-slate-950/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-white">{ex.ticker}</strong>
                  <span className={ex.warning ? "font-bold text-amber-300" : "text-emerald-300"}>
                    {ex.effectiveWeightPct}%
                  </span>
                </div>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  Direct {ex.directWeightPct}% · ETFs {ex.etfLookthroughPct}%
                </p>
                <p className="mt-0.5 truncate text-[10px] text-slate-500">
                  Via: {ex.sources.join(", ")}
                </p>
              </div>
            ))}
          </div>
        )}

        {overlap.hasHiddenConcentration && overlap.diversificationSuggestions.length > 0 && (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-200">
            <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />
            <strong>Diversification Ideas:</strong> Consider balancing mega-cap overlap with{" "}
            {overlap.diversificationSuggestions.join(" · ")}.
          </p>
        )}
      </div>

      {/* 3. Compliance Drift & 90-Day Scholarly Grace Timer */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Clock className="h-4 w-4 text-amber-400" />
          Compliance Drift Monitor &amp; 90-Day Scholarly Grace Timer
        </h3>
        {driftResult.records.length === 0 ? (
          <p className="mt-2 text-xs text-emerald-300">
            All holdings are currently compliant — zero compliance drift detected ✓
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {driftResult.records.map((r) => (
              <div
                key={r.ticker}
                className="rounded-lg border border-rose-500/30 bg-rose-950/15 p-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <strong className="text-white">
                    {r.ticker}{" "}
                    {r.isNewDrift && (
                      <span className="ml-1 rounded bg-rose-500/30 px-1.5 py-0.5 text-[10px] text-rose-200">
                        NEW DRIFT
                      </span>
                    )}
                  </strong>
                  <span className="font-semibold text-amber-300">
                    {r.graceDaysRemaining}d left in 90d window
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Status: {r.currentStatus} · First flagged {r.firstFlaggedAt.slice(0, 10)} ({r.daysElapsed}d elapsed)
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Annual Dividend Purification Ledger */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Annual Dividend Purification Ledger
            </h3>
            <p className="text-xs text-slate-400">
              Log dividends received and track charity purification separately from Zakat.
            </p>
          </div>
          <div className="text-right text-xs">
            <span className="text-slate-400">Purified: </span>
            <strong className="text-emerald-400">{fmtCurrency(totalPaid)}</strong>
            <span className="text-slate-500"> / </span>
            <strong className="text-amber-300">{fmtCurrency(totalOwed)}</strong>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          <input
            value={ledgerTicker}
            onChange={(e) => setLedgerTicker(e.target.value.toUpperCase())}
            placeholder="Ticker (e.g. HLAL)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
          />
          <input
            type="number"
            min={0}
            step="0.01"
            value={ledgerDivUsd}
            onChange={(e) => setLedgerDivUsd(Math.max(0, Number(e.target.value) || 0))}
            placeholder="Dividend ($)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
          />
          <input
            type="number"
            min={0}
            max={100}
            step="0.1"
            value={ledgerImpurePct}
            onChange={(e) => setLedgerImpurePct(Math.max(0, Number(e.target.value) || 0))}
            placeholder="Impure %"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
          />
          <input
            value={ledgerNote}
            onChange={(e) => setLedgerNote(e.target.value)}
            placeholder="Charity note (optional)"
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
          />
          <button
            type="button"
            onClick={handleAddLedger}
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            <Plus className="h-3.5 w-3.5" /> Log Dividend
          </button>
        </div>

        {ledger.length > 0 && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 uppercase text-slate-400">
                <tr>
                  <th className="py-1.5 pr-3">Date</th>
                  <th className="py-1.5 pr-3">Ticker</th>
                  <th className="py-1.5 pr-3">Dividend</th>
                  <th className="py-1.5 pr-3">Impure %</th>
                  <th className="py-1.5 pr-3">Purify Owed</th>
                  <th className="py-1.5 pr-3">Status</th>
                  <th className="py-1.5"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-200">
                {ledger.map((e) => (
                  <tr key={e.id}>
                    <td className="py-1.5 pr-3 text-slate-400">{e.date}</td>
                    <td className="py-1.5 pr-3 font-bold text-white">{e.ticker}</td>
                    <td className="py-1.5 pr-3">{fmtCurrency(e.dividendReceivedUsd)}</td>
                    <td className="py-1.5 pr-3">{e.impurePct}%</td>
                    <td className="py-1.5 pr-3 font-semibold text-amber-300">
                      {fmtCurrency(e.purificationOwedUsd)}
                    </td>
                    <td className="py-1.5 pr-3">
                      <button
                        type="button"
                        onClick={() => handleTogglePaid(e.id)}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          e.purified
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-slate-800 text-slate-300 hover:bg-emerald-500/15"
                        }`}
                      >
                        {e.purified ? "Purified ✓" : "Mark Purified"}
                      </button>
                    </td>
                    <td className="py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteLedger(e.id)}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
