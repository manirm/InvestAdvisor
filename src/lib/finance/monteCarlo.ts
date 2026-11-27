import { createPrng, percentile, round2, sampleNormal } from "@/lib/finance/prng";
import type {
  MonteCarloInput,
  MonteCarloResult,
  MonteCarloYearPoint,
} from "@/types/finance";

/**
 * Two-phase (Accumulation -> Retirement) Monte Carlo wealth & drawdown simulator.
 * Uses seeded log-normal (GBM) returns with inflation-adjusted retirement withdrawals.
 */
export function runMonteCarlo(input: MonteCarloInput): MonteCarloResult {
  const nSims = Math.min(Math.max(Math.round(input.numSimulations || 1500), 100), 10000);
  const yearsToRet = Math.min(Math.max(Math.round(input.yearsToRetirement), 0), 50);
  const retYears = Math.min(Math.max(Math.round(input.retirementYears), 1), 60);
  const totalYears = yearsToRet + retYears;

  const rand = createPrng(input.seed ?? 42);
  const driftPre = input.expectedReturnPreRet - 0.5 * input.volatilityPreRet * input.volatilityPreRet;
  const driftIn = input.expectedReturnInRet - 0.5 * input.volatilityInRet * input.volatilityInRet;

  const yearBalances: number[][] = Array.from({ length: totalYears + 1 }, () => new Array<number>(nSims));
  const depletionYears: number[] = [];

  for (let s = 0; s < nSims; s++) {
    let bal = Math.max(input.initialPortfolio, 1);
    let depletedAt: number | null = null;
    yearBalances[0][s] = bal;

    for (let yr = 1; yr <= totalYears; yr++) {
      const z = sampleNormal(rand);
      if (yr <= yearsToRet) {
        const retFactor = Math.exp(driftPre + input.volatilityPreRet * z);
        bal = bal * retFactor + Math.max(input.annualContribution, 0);
      } else {
        const retFactor = Math.exp(driftIn + input.volatilityInRet * z);
        const inflationFactor = Math.pow(1 + input.inflationRate, yr);
        const netWithdrawal = Math.max(
          (input.annualWithdrawalTodayDollars - input.socialSecurityAnnual) * inflationFactor,
          0
        );
        bal = Math.max(bal * retFactor - netWithdrawal, 0);
        if (bal <= 0 && depletedAt === null) {
          depletedAt = yr;
        }
      }
      yearBalances[yr][s] = bal;
    }

    if (depletedAt !== null) {
      depletionYears.push(depletedAt);
    }
  }

  const terminalBalances = yearBalances[totalYears];
  const survivors = terminalBalances.filter((b) => b > 0).length;
  const successRate = (survivors / nSims) * 100;

  const retStartBalances = yearBalances[yearsToRet];
  const medianRetirementBalance = percentile(retStartBalances, 50);
  const medianTerminalWealth = percentile(terminalBalances, 50);
  const p10TerminalWealth = percentile(terminalBalances, 10);
  const p90TerminalWealth = percentile(terminalBalances, 90);

  // Estimate Sustainable Safe Withdrawal Rate (net real withdrawal / retirement start balance)
  const netRealWithdrawal = Math.max(
    input.annualWithdrawalTodayDollars - input.socialSecurityAnnual,
    0
  );
  const inflAtRet = Math.pow(1 + input.inflationRate, yearsToRet);
  const realRetBal = medianRetirementBalance / Math.max(inflAtRet, 1);
  const swrEstimate =
    realRetBal > 0 ? Math.min(Math.max((netRealWithdrawal / realRetBal) * 100, 0), 15) : 0;

  const trajectory: MonteCarloYearPoint[] = [];
  for (let yr = 0; yr <= totalYears; yr++) {
    trajectory.push({
      year: yr,
      phase: yr <= yearsToRet ? "Accumulation" : "Retirement",
      p10: round2(percentile(yearBalances[yr], 10)),
      p25: round2(percentile(yearBalances[yr], 25)),
      p50: round2(percentile(yearBalances[yr], 50)),
      p75: round2(percentile(yearBalances[yr], 75)),
      p90: round2(percentile(yearBalances[yr], 90)),
    });
  }

  const depletionMedianYear =
    depletionYears.length > 0 ? Math.round(percentile(depletionYears, 50)) : null;

  return {
    successRate: round2(successRate),
    medianTerminalWealth: round2(medianTerminalWealth),
    p10TerminalWealth: round2(p10TerminalWealth),
    p90TerminalWealth: round2(p90TerminalWealth),
    medianRetirementBalance: round2(medianRetirementBalance),
    safeWithdrawalRateEstimate: round2(swrEstimate),
    depletionMedianYear,
    trajectory,
  };
}
