import { getCatalogAsset } from "@/lib/data/marketCatalog";
import { createPrng, round2, sampleNormal } from "@/lib/finance/prng";
import type {
  BacktestInput,
  BacktestPoint,
  BacktestResult,
  BacktestSummary,
} from "@/types/finance";

const RISK_FREE = 0.042;

function summarizeSeries(values: number[], years: number): BacktestSummary {
  if (values.length < 2) {
    return {
      totalReturn: 0,
      cagr: 0,
      volatility: 0,
      sharpeRatio: 0,
      sortinoRatio: 0,
      maxDrawdown: 0,
      finalValue: round2(values[0] ?? 0),
    };
  }

  const start = values[0];
  const end = values[values.length - 1];
  const totalReturn = (end / start - 1) * 100;
  const cagr = (Math.pow(end / start, 1 / Math.max(years, 0.25)) - 1) * 100;

  const monthlyRets: number[] = [];
  let peak = start;
  let maxDd = 0;

  for (let i = 1; i < values.length; i++) {
    const r = values[i] / values[i - 1] - 1;
    monthlyRets.push(r);
    if (values[i] > peak) peak = values[i];
    const dd = values[i] / peak - 1;
    if (dd < maxDd) maxDd = dd;
  }

  const mean = monthlyRets.reduce((s, r) => s + r, 0) / monthlyRets.length;
  const variance =
    monthlyRets.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / Math.max(monthlyRets.length - 1, 1);
  const annVol = Math.sqrt(variance) * Math.sqrt(12);

  const downside = monthlyRets.filter((r) => r < 0);
  const downVar =
    downside.length > 0
      ? downside.reduce((s, r) => s + r * r, 0) / downside.length
      : variance * 0.5;
  const annDownVol = Math.max(Math.sqrt(downVar) * Math.sqrt(12), 0.005);

  const annRet = cagr / 100;
  const sharpe = annVol > 0 ? (annRet - RISK_FREE) / annVol : 0;
  const sortino = (annRet - RISK_FREE) / annDownVol;

  return {
    totalReturn: round2(totalReturn),
    cagr: round2(cagr),
    volatility: round2(annVol * 100),
    sharpeRatio: round2(sharpe),
    sortinoRatio: round2(sortino),
    maxDrawdown: round2(maxDd * 100),
    finalValue: round2(end),
  };
}

/**
 * Deterministic monthly strategy backtester comparing custom portfolio allocations
 * against SPY, AGG, or 60/40 benchmarks across configurable rebalancing frequencies.
 */
export function runBacktest(input: BacktestInput): BacktestResult {
  const years = Math.min(Math.max(Math.round(input.years), 1), 20);
  const months = years * 12;
  const initialCapital = Math.max(input.initialCapital, 100);

  const totalW = input.allocations.reduce((s, a) => s + Math.max(a.weight, 0), 0);
  const normalized =
    totalW > 0
      ? input.allocations.map((a) => ({
          ticker: a.ticker.trim().toUpperCase(),
          weight: Math.max(a.weight, 0) / totalW,
          meta: getCatalogAsset(a.ticker),
        }))
      : [{ ticker: "VTI", weight: 1, meta: getCatalogAsset("VTI") }];

  // Attempt live Yahoo Finance historical monthly backtest when liveHistory is provided
  if (input.liveHistory) {
    const hist = input.liveHistory;
    const requiredBench = input.benchmark === "60/40" ? ["SPY", "AGG"] : [input.benchmark];
    const neededTickers = [...normalized.map((n) => n.ticker), ...requiredBench];
    const allPresent = neededTickers.every((t) => hist[t] && Object.keys(hist[t]).length >= 6);

    if (allPresent) {
      let commonDates = Object.keys(hist[neededTickers[0]]).sort();
      for (let i = 1; i < neededTickers.length; i++) {
        const set = new Set(Object.keys(hist[neededTickers[i]]));
        commonDates = commonDates.filter((d) => set.has(d));
      }

      if (commonDates.length >= 6) {
        const sliceDates = commonDates.slice(-(months + 1));
        const sleeveBalances = normalized.map((a) => initialCapital * a.weight);
        let benchValue = initialCapital;
        let portPeak = initialCapital;
        let benchPeak = initialCapital;
        const portValues: number[] = [initialCapital];
        const benchValues: number[] = [initialCapital];
        const series: BacktestPoint[] = [
          {
            date: sliceDates[0],
            portfolioValue: round2(initialCapital),
            benchmarkValue: round2(initialCapital),
            portfolioDrawdown: 0,
            benchmarkDrawdown: 0,
          },
        ];

        for (let m = 1; m < sliceDates.length; m++) {
          const prevDate = sliceDates[m - 1];
          const currDate = sliceDates[m];

          let benchRet = 0;
          if (input.benchmark === "60/40") {
            const spyRet = hist.SPY[currDate] / hist.SPY[prevDate] - 1;
            const aggRet = hist.AGG[currDate] / hist.AGG[prevDate] - 1;
            benchRet = 0.6 * spyRet + 0.4 * aggRet;
          } else {
            const bSym = input.benchmark;
            benchRet = hist[bSym][currDate] / hist[bSym][prevDate] - 1;
          }
          benchValue = Math.max(benchValue * (1 + benchRet), 1);

          for (let i = 0; i < normalized.length; i++) {
            const sym = normalized[i].ticker;
            const r = hist[sym][currDate] / hist[sym][prevDate] - 1;
            sleeveBalances[i] = Math.max(sleeveBalances[i] * (1 + r), 0);
          }

          const portVal = sleeveBalances.reduce((s, v) => s + v, 0);
          const shouldRebalance =
            input.rebalanceFrequency === "monthly" ||
            (input.rebalanceFrequency === "quarterly" && m % 3 === 0) ||
            (input.rebalanceFrequency === "annual" && m % 12 === 0);

          if (shouldRebalance && portVal > 0) {
            for (let i = 0; i < normalized.length; i++) {
              sleeveBalances[i] = portVal * normalized[i].weight;
            }
          }

          if (portVal > portPeak) portPeak = portVal;
          if (benchValue > benchPeak) benchPeak = benchValue;
          portValues.push(portVal);
          benchValues.push(benchValue);

          series.push({
            date: currDate,
            portfolioValue: round2(portVal),
            benchmarkValue: round2(benchValue),
            portfolioDrawdown: round2((portVal / portPeak - 1) * 100),
            benchmarkDrawdown: round2((benchValue / benchPeak - 1) * 100),
          });
        }

        const actualYears = Math.max((sliceDates.length - 1) / 12, 0.5);
        return {
          portfolioSummary: summarizeSeries(portValues, actualYears),
          benchmarkSummary: summarizeSeries(benchValues, actualYears),
          benchmarkTicker: input.benchmark,
          series,
          dataSource: "Yahoo Finance Live Monthly History (Cloudflare Edge)",
        };
      }
    }
  }

  const rand = createPrng(input.seed ?? 101);
  const spy = getCatalogAsset("SPY");
  const agg = getCatalogAsset("AGG");

  // Track individual sleeve balances for accurate drift & rebalancing
  const sleeveBalances = normalized.map((a) => initialCapital * a.weight);
  let benchValue = initialCapital;
  let portPeak = initialCapital;
  let benchPeak = initialCapital;

  const portValues: number[] = [initialCapital];
  const benchValues: number[] = [initialCapital];
  const series: BacktestPoint[] = [];

  const endYear = new Date().getFullYear();
  const startYear = endYear - years;

  series.push({
    date: `${startYear}-01`,
    portfolioValue: round2(initialCapital),
    benchmarkValue: round2(initialCapital),
    portfolioDrawdown: 0,
    benchmarkDrawdown: 0,
  });

  for (let m = 1; m <= months; m++) {
    // Common market factor + bond factor for realistic correlation
    const marketShock = sampleNormal(rand);
    const bondShock = sampleNormal(rand) * 0.7 - marketShock * 0.2;

    const spyMonthRet =
      spy.histCagr5y / 12 + (spy.volatility / Math.sqrt(12)) * marketShock;
    const aggMonthRet =
      agg.histCagr5y / 12 + (agg.volatility / Math.sqrt(12)) * bondShock;

    let benchRet = spyMonthRet;
    if (input.benchmark === "AGG") benchRet = aggMonthRet;
    if (input.benchmark === "60/40") benchRet = 0.6 * spyMonthRet + 0.4 * aggMonthRet;

    benchValue = Math.max(benchValue * (1 + benchRet), 1);

    for (let i = 0; i < normalized.length; i++) {
      const a = normalized[i].meta;
      const idioShock = sampleNormal(rand);
      const factorZ =
        a.assetClass === "Fixed Income" || a.assetClass === "Cash"
          ? bondShock * 0.8 + idioShock * 0.2
          : marketShock * Math.min(Math.max(a.beta * 0.72, 0.1), 0.9) + idioShock * 0.45;
      const mRet = a.histCagr5y / 12 + (a.volatility / Math.sqrt(12)) * factorZ;
      sleeveBalances[i] = Math.max(sleeveBalances[i] * (1 + mRet), 0);
    }

    const portVal = sleeveBalances.reduce((s, v) => s + v, 0);

    // Apply rebalancing
    const shouldRebalance =
      input.rebalanceFrequency === "monthly" ||
      (input.rebalanceFrequency === "quarterly" && m % 3 === 0) ||
      (input.rebalanceFrequency === "annual" && m % 12 === 0);

    if (shouldRebalance && portVal > 0) {
      for (let i = 0; i < normalized.length; i++) {
        sleeveBalances[i] = portVal * normalized[i].weight;
      }
    }

    if (portVal > portPeak) portPeak = portVal;
    if (benchValue > benchPeak) benchPeak = benchValue;

    portValues.push(portVal);
    benchValues.push(benchValue);

    const yr = startYear + Math.floor((m - 1) / 12);
    const mo = ((m - 1) % 12) + 1;
    series.push({
      date: `${yr}-${String(mo).padStart(2, "0")}`,
      portfolioValue: round2(portVal),
      benchmarkValue: round2(benchValue),
      portfolioDrawdown: round2((portVal / portPeak - 1) * 100),
      benchmarkDrawdown: round2((benchValue / benchPeak - 1) * 100),
    });
  }

  return {
    portfolioSummary: summarizeSeries(portValues, years),
    benchmarkSummary: summarizeSeries(benchValues, years),
    benchmarkTicker: input.benchmark,
    series,
    dataSource: "Local Correlated Factor Backtester",
  };
}
