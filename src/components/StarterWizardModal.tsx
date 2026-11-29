import { useMemo, useState } from "react";
import { Sparkles, X } from "lucide-react";
import {
  buildStarterHalalPortfolio,
  type StarterGoal,
  type StarterRisk,
} from "@/lib/finance/halalInsights";
import { fmtCurrency } from "@/lib/format";
import type { PortfolioConfig } from "@/types/finance";

interface StarterWizardModalProps {
  onApply: (portfolio: PortfolioConfig) => void;
  onClose: () => void;
}

export function StarterWizardModal({ onApply, onClose }: StarterWizardModalProps) {
  const [goal, setGoal] = useState<StarterGoal>("dividend_income");
  const [riskComfort, setRiskComfort] = useState<StarterRisk>("balanced");
  const [budget, setBudget] = useState(10_000);

  const preview = useMemo(
    () =>
      buildStarterHalalPortfolio({
        goal,
        riskComfort,
        initialBudgetUsd: budget,
      }),
    [goal, riskComfort, budget]
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-emerald-500/30 bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-emerald-400" />
            <h2 className="text-sm font-bold text-white">
              30-Second Starter Halal Portfolio Wizard
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-1.5 text-xs text-slate-400">
          Answer 3 quick questions to build a 100% Shariah-compliant starter allocation using Wahed,
          SP Funds, and vetted Halal dividend-growth stocks.
        </p>

        <div className="mt-4 space-y-3 text-xs">
          <div>
            <p className="font-semibold text-slate-200">1. Primary Goal</p>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {(
                [
                  ["dividend_income", "Dividend Income"],
                  ["growth", "Long-Term Growth"],
                  ["retirement", "Retirement Stability"],
                ] as Array<[StarterGoal, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setGoal(id)}
                  className={`rounded-lg border px-2.5 py-2 font-semibold transition ${
                    goal === id
                      ? "border-emerald-500 bg-emerald-500/20 text-emerald-200"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="font-semibold text-slate-200">2. Risk Comfort</p>
            <div className="mt-1.5 grid grid-cols-3 gap-2">
              {(
                [
                  ["calm", "Calm (More Sukuk)"],
                  ["balanced", "Balanced"],
                  ["aggressive", "Aggressive Growth"],
                ] as Array<[StarterRisk, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRiskComfort(id)}
                  className={`rounded-lg border px-2.5 py-2 font-semibold transition ${
                    riskComfort === id
                      ? "border-sky-500 bg-sky-500/20 text-sky-200"
                      : "border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="block font-semibold text-slate-200">
            3. Starting Portfolio Amount ($)
            <input
              type="number"
              min={500}
              step={500}
              value={budget}
              onChange={(e) => setBudget(Math.max(500, Number(e.target.value) || 5000))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </label>
        </div>

        {/* Live Preview */}
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs">
          <p className="font-semibold text-emerald-300">
            Preview: {preview.name} ({fmtCurrency(budget)})
          </p>
          <ul className="mt-2 space-y-1 text-slate-300">
            {preview.holdings.map((h) => (
              <li key={h.ticker} className="flex items-center justify-between">
                <span>
                  <strong className="text-white">{h.ticker}</strong> — {h.name}
                </span>
                <span className="font-semibold text-emerald-300">{h.targetWeight}%</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 px-3.5 py-2 text-xs text-slate-300"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onApply(preview);
              onClose();
            }}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Load Starter Halal Portfolio
          </button>
        </div>
      </div>
    </div>
  );
}
