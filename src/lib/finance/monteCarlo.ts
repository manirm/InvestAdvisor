import { createPrng, percentile, round2, sampleNormal } from "@/lib/finance/prng";
import type {
  CrisisScenarioOutcome,
  MonteCarloInput,
  MonteCarloResult,
  MonteCarloYearPoint,
} from "@/types/finance";

/**
 * Samples a unit-variance Student-t shock (df = 5) to model realistic fat-tail market crashes.
 */
function sampleStudentTUnit(rand: () => number, df = 5): number {
  const z = sampleNormal(rand);
  let chiSq = 0;
  for (let i = 0; i < df; i++) {
    const n = sampleNormal(rand);
    chiSq += n * n;
  }
  const tRaw = z / Math.sqrt(Math.max(chiSq / df, 1e-6));
  const scale = Math.sqrt((df - 2) / df); // Normalize variance to 1.0
  return Math.min(Math.max(tRaw * scale, -6.5), 6.5);
}

/**
 * Two-phase (Accumulation -> Retirement) Monte Carlo wealth & drawdown simulator.
 * Supports standard Normal GBM or Fat-Tail Student-t (df=5) return shocks.
 */
export function runMonteCarlo(input: MonteCarloInput): MonteCarloResult {
  const nSims = Math.min(Math.max(Math.round(input.numSimulations || 1500), 100), 10000);
  const yearsToRet = Math.min(Math.max(Math.round(input.yearsToRetirement), 0), 50);
  const retYears = Math.min(Math.max(Math.round(input.retirementYears), 1), 60);
  const totalYears = yearsToRet + retYears;
  const useFatTails = input.distribution === "student_t";

  const rand = createPrng(input.seed ?? 42);
  const driftPre =
    input.expectedReturnPreRet - 0.5 * input.volatilityPreRet * input.volatilityPreRet;
  const driftIn =
    input.expectedReturnInRet - 0.5 * input.volatilityInRet * input.volatilityInRet;

  const yearBalances: number[][] = Array.from(
    { length: totalYears + 1 },
    () => new Array<number>(nSims)
  );
  const depletionYears: number[] = [];

  for (let s = 0; s < nSims; s++) {
    let bal = Math.max(input.initialPortfolio, 1);
    let depletedAt: number | null = null;
    yearBalances[0][s] = bal;

    for (let yr = 1; yr <= totalYears; yr++) {
      const z = useFatTails ? sampleStudentTUnit(rand, 5) : sampleNormal(rand);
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

const CRISIS_SHOCKS: Array<{
  id: string;
  name: string;
  period: string;
  description: string;
  recoveryMonths: number;
  shocks: Record<string, number>;
}> = [
  {
    id: "rate-hike-2022",
    name: "2022 Inflation & Rate-Hike Bear",
    period: "Jan–Oct 2022",
    description: "Stocks and long-duration bonds fell simultaneously as Fed rates surged.",
    recoveryMonths: 18,
    shocks: {
      "US Equity": -0.24,
      "International Equity": -0.26,
      "Fixed Income": -0.15,
      "Real Estate": -0.29,
      Commodities: 0.04,
      Cash: 0.02,
    },
  },
  {
    id: "covid-2020",
    name: "2020 COVID-19 Liquidity Shock",
    period: "Feb–Mar 2020",
    description: "Sharp 34% equity plunge followed by rapid fiscal/monetary V-shaped recovery.",
    recoveryMonths: 6,
    shocks: {
      "US Equity": -0.34,
      "International Equity": -0.35,
      "Fixed Income": 0.02,
      "Real Estate": -0.38,
      Commodities: -0.04,
      Cash: 0.005,
    },
  },
  {
    id: "gfc-2008",
    name: "2008 Global Financial Crisis",
    period: "Oct 2007–Mar 2009",
    description: "Severe multi-quarter credit & equity drawdown testing sequence-of-returns resilience.",
    recoveryMonths: 49,
    shocks: {
      "US Equity": -0.51,
      "International Equity": -0.56,
      "Fixed Income": 0.05,
      "Real Estate": -0.64,
      Commodities: 0.12,
      Cash: 0.02,
    },
  },
];

export function runCrisisStressTests(
  allocationByClass: Record<string, number>,
  totalPortfolioValue: number
): CrisisScenarioOutcome[] {
  return CRISIS_SHOCKS.map((c) => {
    let weightedShock = 0;
    for (const [cls, weightPct] of Object.entries(allocationByClass)) {
      const shock = c.shocks[cls] ?? -0.25;
      weightedShock += (weightPct / 100) * shock;
    }
    return {
      id: c.id,
      name: c.name,
      period: c.period,
      description: c.description,
      portfolioDrawdownPct: round2(weightedShock * 100),
      dollarImpact: round2(totalPortfolioValue * weightedShock),
      estimatedRecoveryMonths: c.recoveryMonths,
    };
  });
}
