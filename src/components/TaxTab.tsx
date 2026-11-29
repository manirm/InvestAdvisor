import { useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { analyzeTaxLossHarvesting, compareWithdrawalStrategies } from "@/lib/finance/tax";
import { buildZakatHandoffPayload, createHandoffUrl } from "@/lib/hub/hubAdapter";
import { fmtCurrency } from "@/lib/format";
import type { PortfolioAnalysis, PortfolioConfig } from "@/types/finance";

interface TaxTabProps {
  portfolio: PortfolioConfig;
  analysis: PortfolioAnalysis;
  onStageTrade?: (trade: {
    ticker: string;
    side: "BUY" | "SELL";
    notionalUsd: number;
    rationale: string;
  }) => void;
}

export function TaxTab({ portfolio, analysis, onStageTrade }: TaxTabProps) {
  const [marginalRate, setMarginalRate] = useState(32);
  const [ltcgRate, setLtcgRate] = useState(15);
  const [minLoss, setMinLoss] = useState(500);
  const [halalOnly, setHalalOnly] = useState(true);

  const [annualSpending, setAnnualSpending] = useState(75000);
  const [years, setYears] = useState(25);
  const [ordinaryTaxRate, setOrdinaryTaxRate] = useState(22);

  const tlh = useMemo(
    () =>
      analyzeTaxLossHarvesting({
        holdings: portfolio.holdings,
        marginalTaxRate: marginalRate / 100,
        longTermCapGainsRate: ltcgRate / 100,
        minLossThreshold: minLoss,
        halalOnly,
      }),
    [portfolio.holdings, marginalRate, ltcgRate, minLoss, halalOnly]
  );

  const withdrawal = useMemo(
    () =>
      compareWithdrawalStrategies({
        taxableBalance: analysis.balancesByAccount.Taxable || 250000,
        taxDeferredBalance: analysis.balancesByAccount["Tax-Deferred"] || 500000,
        rothBalance: analysis.balancesByAccount.Roth || 150000,
        annualSpending,
        years,
        expectedReturn: 0.055,
        inflationRate: 0.025,
        ordinaryTaxRate: ordinaryTaxRate / 100,
        capGainsTaxRate: ltcgRate / 100,
        taxableGainRatio: 0.5,
      }),
    [analysis.balancesByAccount, annualSpending, years, ordinaryTaxRate, ltcgRate]
  );

  const zakatHref = createHandoffUrl("zakat-calc", buildZakatHandoffPayload(analysis));

  return (
    <div className="space-y-6">
      {/* Tax-Loss Harvesting Scanner */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Tax-Loss Harvesting (TLH) Scanner</h3>
            <p className="text-xs text-slate-400">
              Scans Taxable lots for unrealized losses, suggests non-substantially-identical replacement ETFs, and flags 30-day wash-sale rules.
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] uppercase text-slate-400">Est. Tax Savings</p>
            <p className="text-xl font-bold text-emerald-400">
              {fmtCurrency(tlh.totalEstimatedTaxSavings)}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="grid grid-cols-3 gap-3 sm:max-w-lg">
            <label className="text-xs text-slate-300">
              Marginal Tax %
              <input
                type="number"
                value={marginalRate}
                onChange={(e) => setMarginalRate(Number(e.target.value) || 32)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-300">
              Long-Term CG %
              <input
                type="number"
                value={ltcgRate}
                onChange={(e) => setLtcgRate(Number(e.target.value) || 15)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-300">
              Min Loss ($)
              <input
                type="number"
                step={100}
                value={minLoss}
                onChange={(e) => setMinLoss(Math.max(Number(e.target.value) || 0, 0))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
          </div>
          <label className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-200">
            <input
              type="checkbox"
              checked={halalOnly}
              onChange={(e) => setHalalOnly(e.target.checked)}
              className="h-4 w-4 accent-emerald-500"
            />
            Halal Replacements Only (HLAL / SPUS / UMMA / SPSK)
          </label>
        </div>

        {tlh.opportunities.length === 0 ? (
          <p className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            No Taxable holdings currently exceed the {fmtCurrency(minLoss)} loss threshold.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 uppercase text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Ticker</th>
                  <th className="py-2 pr-3">Term</th>
                  <th className="py-2 pr-3">Unrealized Loss</th>
                  <th className="py-2 pr-3">Est. Tax Savings</th>
                  <th className="py-2 pr-3">Replacement ETF</th>
                  <th className="py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-200">
                {tlh.opportunities.map((o) => (
                  <tr key={o.ticker}>
                    <td className="py-2.5 pr-3 font-bold text-white">{o.ticker}</td>
                    <td className="py-2.5 pr-3">{o.term}</td>
                    <td className="py-2.5 pr-3 text-rose-400">-{fmtCurrency(o.unrealizedLoss)}</td>
                    <td className="py-2.5 pr-3 font-semibold text-emerald-400">
                      {fmtCurrency(o.estimatedTaxSavings)}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-sky-400">
                      {o.suggestedReplacement}
                    </td>
                    <td className="py-2.5 text-slate-400">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span>{o.replacementNote}</span>
                        {onStageTrade && (
                          <button
                            type="button"
                            onClick={() =>
                              onStageTrade({
                                ticker: o.suggestedReplacement,
                                side: "BUY",
                                notionalUsd: Math.min(o.marketValue, 500),
                                rationale: `TLH replacement for ${o.ticker}: ${o.replacementNote}`,
                              })
                            }
                            className="rounded bg-emerald-600/80 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                          >
                            Stage {o.suggestedReplacement}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Withdrawal Sequencing Comparator */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Retirement Withdrawal Sequencing Comparator
            </h3>
            <p className="text-xs text-slate-400">
              Uses your portfolio&apos;s Taxable ({fmtCurrency(analysis.balancesByAccount.Taxable)}),
              Tax-Deferred ({fmtCurrency(analysis.balancesByAccount["Tax-Deferred"])}), and Roth (
              {fmtCurrency(analysis.balancesByAccount.Roth)}) balances.
            </p>
          </div>
          <div className="text-right">
            <p className="text-[11px] uppercase text-slate-400">Tax Savings vs. Worst</p>
            <p className="text-lg font-bold text-sky-400">
              {fmtCurrency(withdrawal.taxSavingsVsWorst)}
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 sm:max-w-lg">
          <label className="text-xs text-slate-300">
            Annual Spend ($)
            <input
              type="number"
              step={2500}
              value={annualSpending}
              onChange={(e) => setAnnualSpending(Math.max(Number(e.target.value) || 50000, 5000))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Years
            <input
              type="number"
              min={5}
              max={45}
              value={years}
              onChange={(e) => setYears(Math.min(Math.max(Number(e.target.value) || 25, 5), 45))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Ordinary Tax %
            <input
              type="number"
              value={ordinaryTaxRate}
              onChange={(e) => setOrdinaryTaxRate(Number(e.target.value) || 22)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
            />
          </label>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {withdrawal.strategies.map((s) => {
            const isRec = s.strategyName === withdrawal.recommendedStrategy;
            return (
              <div
                key={s.strategyName}
                className={`rounded-xl border p-4 ${
                  isRec
                    ? "border-emerald-500/40 bg-emerald-500/10"
                    : "border-slate-800 bg-slate-950/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-white">{s.strategyName}</h4>
                  {isRec && (
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Best
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{s.description}</p>
                <div className="mt-3 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Ending After-Tax Wealth:</span>
                    <strong className="text-white">{fmtCurrency(s.endingAfterTaxWealth)}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Total Taxes Paid:</span>
                    <span className="text-rose-300">{fmtCurrency(s.totalTaxesPaid)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Effective Rate / Funded:</span>
                    <span className="text-slate-200">
                      {s.effectiveTaxRate.toFixed(1)}% · {s.yearsFunded}/{years} yrs
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Zakat Portfolio Summary Card */}
      <div className="print-card rounded-xl border border-purple-500/30 bg-purple-500/5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              🌙 Zakat Portfolio Breakdown (Synced for ZakatCalc)
            </h3>
            <p className="text-xs text-slate-400">
              Zakatable holdings total{" "}
              <strong className="text-white">
                {fmtCurrency(analysis.zakatSummary.totalZakatableValue)}
              </strong>{" "}
              → Estimated 2.5% Zakat:{" "}
              <strong className="text-purple-300">
                {fmtCurrency(analysis.zakatSummary.estimatedZakatDue)}
              </strong>{" "}
              (verify Nisab &amp; retirement methodology in ZakatCalc).
            </p>
          </div>
          <a
            href={zakatHref}
            target="_blank"
            rel="noopener noreferrer"
            className="no-print inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-purple-500"
          >
            Open in ZakatCalc
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
