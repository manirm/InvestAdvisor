import { getCatalogAsset } from "@/lib/data/marketCatalog";
import { createPrng, percentile, round2, sampleNormal } from "@/lib/finance/prng";
import type {
  DcfSensitivityCell,
  StockGrowthInput,
  StockGrowthResult,
  StockScenarioOutcome,
  StockYearProjection,
} from "@/types/finance";

function computeDcfValue(
  eps0: number,
  growthRate: number,
  horizonYears: number,
  discountRate: number,
  terminalGrowthRate: number
): number {
  const disc = Math.max(discountRate, terminalGrowthRate + 0.02);
  let pvCashflows = 0;
  let cf = eps0;
  for (let yr = 1; yr <= horizonYears; yr++) {
    cf *= 1 + growthRate;
    pvCashflows += cf / Math.pow(1 + disc, yr);
  }
  const terminalVal = (cf * (1 + terminalGrowthRate)) / (disc - terminalGrowthRate);
  const pvTerminal = terminalVal / Math.pow(1 + disc, horizonYears);
  return Math.max(pvCashflows + pvTerminal, 0.01);
}

/**
 * Reverse DCF solver (bisection): finds the annual EPS growth rate implied by currentPrice.
 */
function solveReverseDcfGrowth(
  targetPrice: number,
  eps0: number,
  horizonYears: number,
  discountRate: number,
  terminalGrowthRate: number
): number {
  let lo = -0.25;
  let hi = 0.85;
  for (let iter = 0; iter < 40; iter++) {
    const mid = (lo + hi) / 2;
    const val = computeDcfValue(eps0, mid, horizonYears, discountRate, terminalGrowthRate);
    if (val < targetPrice) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Individual Stock Future Growth & Valuation Engine.
 * Combines Bear/Base/Bull EPS & P/E multiple projections, 2-stage DCF intrinsic value,
 * sensitivity matrix, and seeded Geometric Brownian Motion (GBM) Monte Carlo price cones.
 */
export function analyzeStockGrowth(input: StockGrowthInput): StockGrowthResult {
  const ticker = input.ticker.trim().toUpperCase() || "MSFT";
  const meta = getCatalogAsset(ticker);

  const price =
    input.customPrice !== undefined && input.customPrice !== null && input.customPrice > 0
      ? input.customPrice
      : meta.price;
  const pe =
    input.customPe !== undefined && input.customPe !== null && input.customPe > 0
      ? input.customPe
      : meta.peRatio;
  const divYield =
    input.customDividendYield !== undefined && input.customDividendYield !== null && input.customDividendYield >= 0
      ? input.customDividendYield
      : meta.dividendYield;
  const beta =
    input.customBeta !== undefined && input.customBeta !== null && input.customBeta > 0
      ? input.customBeta
      : meta.beta;
  const histCagr =
    input.customHistCagr !== undefined && input.customHistCagr !== null
      ? input.customHistCagr
      : meta.histCagr5y;
  const annVol =
    input.customVolatility !== undefined && input.customVolatility !== null && input.customVolatility > 0
      ? input.customVolatility
      : meta.volatility;

  // Anchor base growth rate to mean-reverting historical CAGR
  const inferredBase = Math.min(Math.max(0.55 * histCagr + 0.45 * 0.09, 0.03), 0.28);
  const baseG =
    input.baseGrowthRate !== undefined && input.baseGrowthRate !== null
      ? input.baseGrowthRate
      : inferredBase;
  const bearG =
    input.bearGrowthRate !== undefined && input.bearGrowthRate !== null
      ? input.bearGrowthRate
      : Math.max(baseG - 0.06, -0.05);
  const bullG =
    input.bullGrowthRate !== undefined && input.bullGrowthRate !== null
      ? input.bullGrowthRate
      : Math.min(baseG + 0.06, 0.45);

  const effectivePe = pe && pe > 0 ? pe : 20.0;
  const eps0 = price / effectivePe;

  // Multiple compression/expansion across scenarios
  const bearPe = Math.max(effectivePe * 0.8, 10.0);
  const basePe = effectivePe > 28 ? effectivePe * 0.95 : effectivePe;
  const bullPe = Math.min(effectivePe * 1.12, 48.0);

  const horizon = Math.min(Math.max(Math.round(input.horizonYears), 1), 15);
  const initialInvestment = Math.max(input.initialInvestment, 1);

  const projectPrice = (yr: number, g: number, targetPe: number): number => {
    const frac = horizon > 0 ? yr / horizon : 1.0;
    const blendedPe = effectivePe + (targetPe - effectivePe) * frac;
    const epsT = eps0 * Math.pow(1 + g, yr);
    const divFactor = input.reinvestDividends ? Math.pow(1 + divYield, yr) : 1.0;
    return Math.max(epsT * blendedPe * divFactor, 0.01);
  };

  // 2-stage DCF intrinsic value & Reverse DCF (Market-Implied Growth)
  const dcfValue = computeDcfValue(
    eps0,
    baseG,
    horizon,
    input.discountRate,
    input.terminalGrowthRate
  );
  const marginOfSafety = dcfValue > 0 ? ((dcfValue - price) / dcfValue) * 100 : 0;
  const reverseDcfImpliedGrowth = solveReverseDcfGrowth(
    price,
    eps0,
    horizon,
    input.discountRate,
    input.terminalGrowthRate
  );
  const rf = input.riskFreeRate ?? 0.042;
  const capmDiscountRate = Math.min(Math.max(rf + beta * 0.05, 0.05), 0.22);

  // 2D DCF sensitivity matrix (3 growth rates x 3 discount rates)
  const growthOffsets = [-0.03, 0, 0.03];
  const discountOffsets = [-0.015, 0, 0.015];
  const sensitivityMatrix: DcfSensitivityCell[] = [];
  for (const dg of growthOffsets) {
    for (const dd of discountOffsets) {
      const gCell = Math.max(baseG + dg, -0.05);
      const dCell = Math.max(input.discountRate + dd, input.terminalGrowthRate + 0.02);
      sensitivityMatrix.push({
        growthRatePct: round2(gCell * 100),
        discountRatePct: round2(dCell * 100),
        intrinsicValue: round2(
          computeDcfValue(eps0, gCell, horizon, dCell, input.terminalGrowthRate)
        ),
      });
    }
  }

  // Seeded GBM Monte Carlo price paths
  const nSims = Math.min(Math.max(Math.round(input.numSimulations || 1500), 200), 5000);
  const rand = createPrng(input.seed ?? 42);
  const mu = baseG + (input.reinvestDividends ? divYield : 0);
  const drift = mu - 0.5 * annVol * annVol;

  const yearSamples: number[][] = Array.from({ length: horizon + 1 }, () => new Array<number>(nSims));
  for (let s = 0; s < nSims; s++) {
    let p = price;
    yearSamples[0][s] = p;
    for (let yr = 1; yr <= horizon; yr++) {
      const z = sampleNormal(rand);
      p = p * Math.exp(drift + annVol * z);
      yearSamples[yr][s] = p;
    }
  }

  const terminalPrices = yearSamples[horizon];
  let positiveCount = 0;
  let doubleCount = 0;
  for (const tp of terminalPrices) {
    if (tp > price) positiveCount++;
    if (tp >= price * 2.0) doubleCount++;
  }
  const probPositive = (positiveCount / nSims) * 100;
  const probDouble = (doubleCount / nSims) * 100;

  const trajectory: StockYearProjection[] = [];
  for (let yr = 0; yr <= horizon; yr++) {
    trajectory.push({
      year: yr,
      bearPrice: round2(projectPrice(yr, bearG, bearPe)),
      basePrice: round2(projectPrice(yr, baseG, basePe)),
      bullPrice: round2(projectPrice(yr, bullG, bullPe)),
      mcP10: round2(percentile(yearSamples[yr], 10)),
      mcP50: round2(percentile(yearSamples[yr], 50)),
      mcP90: round2(percentile(yearSamples[yr], 90)),
    });
  }

  const scenarioDefs: Array<{ label: "Bear" | "Base" | "Bull"; g: number; exitPe: number }> = [
    { label: "Bear", g: bearG, exitPe: bearPe },
    { label: "Base", g: baseG, exitPe: basePe },
    { label: "Bull", g: bullG, exitPe: bullPe },
  ];

  const scenarios: StockScenarioOutcome[] = scenarioDefs.map(({ label, g, exitPe }) => {
    const projP = projectPrice(horizon, g, exitPe);
    const totalReturnPct = (projP / price - 1) * 100;
    const impliedCagrPct = (Math.pow(projP / price, 1 / horizon) - 1) * 100;
    const projectedInvestmentValue = initialInvestment * (projP / price);
    return {
      scenario: label,
      annualGrowthRatePct: round2(g * 100),
      exitPeMultiple: round2(exitPe),
      projectedPrice: round2(projP),
      totalReturnPct: round2(totalReturnPct),
      impliedCagrPct: round2(impliedCagrPct),
      projectedInvestmentValue: round2(projectedInvestmentValue),
    };
  });

  return {
    ticker,
    name: input.customName || meta.name,
    sector: input.customSector || meta.sector,
    currentPrice: round2(price),
    peRatio: pe !== null ? round2(pe) : null,
    estimatedEps: round2(eps0),
    dividendYieldPct: round2(divYield * 100),
    beta: round2(beta),
    historicalCagrPct: round2(histCagr * 100),
    annualizedVolatilityPct: round2(annVol * 100),
    dcfIntrinsicValue: round2(dcfValue),
    marginOfSafetyPct: round2(marginOfSafety),
    reverseDcfImpliedGrowthPct: round2(reverseDcfImpliedGrowth * 100),
    capmDiscountRatePct: round2(capmDiscountRate * 100),
    probPositiveReturnPct: round2(probPositive),
    probDoublePct: round2(probDouble),
    scenarios,
    trajectory,
    sensitivityMatrix,
    dataSource: input.dataSourceLabel || "Offline Curated Baseline",
  };
}
