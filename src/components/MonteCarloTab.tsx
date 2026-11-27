import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowUpRight, ShieldAlert, SlidersHorizontal } from "lucide-react";
import { runCrisisStressTests, runMonteCarlo } from "@/lib/finance/monteCarlo";
import { buildRetiraHandoffPayload, createHandoffUrl } from "@/lib/hub/hubAdapter";
import { fmtCurrency, fmtPct } from "@/lib/format";
import type { PortfolioAnalysis } from "@/types/finance";

interface MonteCarloTabProps {
  analysis: PortfolioAnalysis;
}

export function MonteCarloTab({ analysis }: MonteCarloTabProps) {
  const [initialPortfolio, setInitialPortfolio] = useState(
    Math.round(analysis.metrics.totalValue) || 400000
  );
  const [annualContribution, setAnnualContribution] = useState(24000);
  const [yearsToRetirement, setYearsToRetirement] = useState(15);
  const [retirementYears, setRetirementYears] = useState(30);
  const [annualWithdrawal, setAnnualWithdrawal] = useState(65000);
  const [socialSecurity, setSocialSecurity] = useState(24000);
  const [retPre, setRetPre] = useState(7.5);
  const [volPre, setVolPre] = useState(14.0);
  const [retIn, setRetIn] = useState(5.5);
  const [volIn, setVolIn] = useState(10.0);
  const [inflation, setInflation] = useState(2.5);
  const [distribution, setDistribution] = useState<"normal" | "student_t">("student_t");

  const result = useMemo(
    () =>
      runMonteCarlo({
        initialPortfolio,
        annualContribution,
        yearsToRetirement,
        retirementYears,
        annualWithdrawalTodayDollars: annualWithdrawal,
        socialSecurityAnnual: socialSecurity,
        expectedReturnPreRet: retPre / 100,
        volatilityPreRet: volPre / 100,
        expectedReturnInRet: retIn / 100,
        volatilityInRet: volIn / 100,
        inflationRate: inflation / 100,
        numSimulations: 1500,
        seed: 42,
        distribution,
      }),
    [
      initialPortfolio,
      annualContribution,
      yearsToRetirement,
      retirementYears,
      annualWithdrawal,
      socialSecurity,
      retPre,
      volPre,
      retIn,
      volIn,
      inflation,
      distribution,
    ]
  );

  const crisisTests = useMemo(
    () => runCrisisStressTests(analysis.allocationByClass, initialPortfolio),
    [analysis.allocationByClass, initialPortfolio]
  );

  const retiraHref = createHandoffUrl("retira", {
    ...buildRetiraHandoffPayload(analysis),
    annualContribution,
    yearsToRetirement,
    retirementYears,
    annualWithdrawalTodayDollars: annualWithdrawal,
    socialSecurityAnnual: socialSecurity,
  });

  return (
    <div className="space-y-6">
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Monte Carlo Accumulation &amp; Retirement Drawdown
            </h3>
            <p className="text-xs text-slate-400">
              1,500 seeded stochastic paths modeling inflation-adjusted retirement withdrawals.
            </p>
          </div>
          <a
            href={retiraHref}
            target="_blank"
            rel="noopener noreferrer"
            className="no-print inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20"
          >
            Continue Deep Modeling in Retira
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <label className="text-xs text-slate-300">
            Starting Portfolio ($)
            <input
              type="number"
              step={5000}
              value={initialPortfolio}
              onChange={(e) => setInitialPortfolio(Math.max(Number(e.target.value) || 0, 1000))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Annual Savings ($)
            <input
              type="number"
              step={1000}
              value={annualContribution}
              onChange={(e) => setAnnualContribution(Math.max(Number(e.target.value) || 0, 0))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Years to Retire
            <input
              type="number"
              min={0}
              max={45}
              value={yearsToRetirement}
              onChange={(e) => setYearsToRetirement(Math.min(Math.max(Number(e.target.value) || 0, 0), 45))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Retirement Years
            <input
              type="number"
              min={5}
              max={50}
              value={retirementYears}
              onChange={(e) => setRetirementYears(Math.min(Math.max(Number(e.target.value) || 25, 5), 50))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Annual Spend (Today $)
            <input
              type="number"
              step={2000}
              value={annualWithdrawal}
              onChange={(e) => setAnnualWithdrawal(Math.max(Number(e.target.value) || 0, 0))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-slate-300">
            Social Security / yr ($)
            <input
              type="number"
              step={1000}
              value={socialSecurity}
              onChange={(e) => setSocialSecurity(Math.max(Number(e.target.value) || 0, 0))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white"
            />
          </label>
        </div>

        <details className="no-print mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-300">
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
            Advanced Return, Volatility, Fat-Tail Shocks &amp; Inflation Assumptions
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-6">
            <label className="text-xs text-slate-400">
              Shock Distribution
              <select
                value={distribution}
                onChange={(e) => setDistribution(e.target.value as "normal" | "student_t")}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
              >
                <option value="student_t">Fat-Tail (Student-t)</option>
                <option value="normal">Standard Normal</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Pre-Ret Return %
              <input
                type="number"
                step="0.5"
                value={retPre}
                onChange={(e) => setRetPre(Number(e.target.value) || 7.5)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Pre-Ret Vol %
              <input
                type="number"
                step="0.5"
                value={volPre}
                onChange={(e) => setVolPre(Number(e.target.value) || 14)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              In-Ret Return %
              <input
                type="number"
                step="0.5"
                value={retIn}
                onChange={(e) => setRetIn(Number(e.target.value) || 5.5)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              In-Ret Vol %
              <input
                type="number"
                step="0.5"
                value={volIn}
                onChange={(e) => setVolIn(Number(e.target.value) || 10)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Inflation %
              <input
                type="number"
                step="0.25"
                value={inflation}
                onChange={(e) => setInflation(Number(e.target.value) || 2.5)}
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-sm text-white"
              />
            </label>
          </div>
        </details>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <p className="text-xs uppercase text-slate-400">Success Probability</p>
          <p
            className={`mt-1 text-2xl font-bold ${
              result.successRate >= 85
                ? "text-emerald-400"
                : result.successRate >= 70
                ? "text-amber-400"
                : "text-rose-400"
            }`}
          >
            {result.successRate.toFixed(1)}%
          </p>
          <p className="text-xs text-slate-400">Paths ending &gt; $0</p>
        </div>
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <p className="text-xs uppercase text-slate-400">Median at Retirement</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {fmtCurrency(result.medianRetirementBalance, true)}
          </p>
          <p className="text-xs text-slate-400">Year {yearsToRetirement}</p>
        </div>
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <p className="text-xs uppercase text-slate-400">Median Terminal Wealth</p>
          <p className="mt-1 text-2xl font-bold text-sky-400">
            {fmtCurrency(result.medianTerminalWealth, true)}
          </p>
          <p className="text-xs text-slate-400">
            P10: {fmtCurrency(result.p10TerminalWealth, true)}
          </p>
        </div>
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-4">
          <p className="text-xs uppercase text-slate-400">Implied Withdrawal Rate</p>
          <p className="mt-1 text-2xl font-bold text-white">
            {result.safeWithdrawalRateEstimate.toFixed(2)}%
          </p>
          <p className="text-xs text-slate-400">
            {result.depletionMedianYear
              ? `Failed runs median depletion: Yr ${result.depletionMedianYear}`
              : "No median depletion"}
          </p>
        </div>
      </div>

      {/* Fan Chart */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="text-sm font-semibold text-slate-200">
          Wealth Percentile Fan Chart (P10 / P25 / P50 / P75 / P90)
        </h3>
        <div className="mt-4 h-80">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={result.trajectory}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="year" stroke="#94a3b8" fontSize={12} tickFormatter={(v) => `Yr ${v}`} />
              <YAxis stroke="#94a3b8" fontSize={12} tickFormatter={(v) => fmtCurrency(v, true)} />
              <Tooltip
                formatter={(v: number) => fmtCurrency(v)}
                labelFormatter={(l) => `Year ${l}`}
                contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", borderRadius: "8px" }}
              />
              <Area type="monotone" dataKey="p90" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.08} name="P90" />
              <Area type="monotone" dataKey="p75" stroke="#2dd4bf" fill="#2dd4bf" fillOpacity={0.12} name="P75" />
              <Area type="monotone" dataKey="p50" stroke="#10b981" strokeWidth={2.5} fill="#10b981" fillOpacity={0.18} name="Median (P50)" />
              <Area type="monotone" dataKey="p25" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.08} name="P25" />
              <Area type="monotone" dataKey="p10" stroke="#f43f5e" fill="#f43f5e" fillOpacity={0.08} name="P10" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Historical Crisis Stress Test Replay */}
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-white">
            Historical Crisis Stress Test Replay (Your Current Asset Mix)
          </h3>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Estimated peak-to-trough drawdown if your current allocation experienced historical crash regimes.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          {crisisTests.map((c) => (
            <div
              key={c.id}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-white">{c.name}</h4>
                <span className="text-[10px] text-slate-500">{c.period}</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">{c.description}</p>
              <div className="mt-3 flex items-baseline justify-between">
                <span className="text-lg font-bold text-rose-400">
                  {fmtPct(c.portfolioDrawdownPct, 1)}
                </span>
                <span className="text-xs font-semibold text-rose-300">
                  {fmtCurrency(c.dollarImpact)}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500">
                Typical historical recovery: ~{c.estimatedRecoveryMonths} months
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
