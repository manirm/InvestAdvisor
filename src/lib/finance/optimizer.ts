import { getCatalogAsset } from "@/lib/data/marketCatalog";
import { createPrng, round2 } from "@/lib/finance/prng";
import type {
  Holding,
  OptimizedStrategy,
  PortfolioOptimizationResult,
} from "@/types/finance";

function portfolioStats(
  weights: number[],
  expectedReturns: number[],
  covMatrix: number[][],
  riskFreeRate: number
) {
  let ret = 0;
  let variance = 0;
  for (let i = 0; i < weights.length; i++) {
    ret += weights[i] * expectedReturns[i];
    for (let j = 0; j < weights.length; j++) {
      variance += weights[i] * weights[j] * covMatrix[i][j];
    }
  }
  const vol = Math.sqrt(Math.max(variance, 1e-8));
  const sharpe = (ret - riskFreeRate) / vol;
  return { ret, vol, sharpe };
}

function buildFallbackCorrelation(holdings: Holding[]): {
  corr: number[][];
  vols: number[];
  expRets: number[];
} {
  const n = holdings.length;
  const corr: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const vols: number[] = [];
  const expRets: number[] = [];

  for (let i = 0; i < n; i++) {
    const m = getCatalogAsset(holdings[i].ticker);
    vols.push(m.volatility);
    expRets.push(Math.min(Math.max(0.5 * m.histCagr5y + 0.5 * 0.08, 0.02), 0.18));
  }

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        corr[i][j] = 1.0;
      } else {
        const ci = holdings[i].assetClass;
        const cj = holdings[j].assetClass;
        if (ci === "Cash" || cj === "Cash") corr[i][j] = 0.05;
        else if (ci === cj) corr[i][j] = 0.82;
        else if (
          (ci === "US Equity" && cj === "International Equity") ||
          (ci === "International Equity" && cj === "US Equity")
        )
          corr[i][j] = 0.78;
        else if (ci === "Fixed Income" || cj === "Fixed Income") corr[i][j] = 0.12;
        else if (ci === "Commodities" || cj === "Commodities") corr[i][j] = 0.15;
        else corr[i][j] = 0.58;
      }
    }
  }

  return { corr, vols, expRets };
}

/**
 * Computes empirical correlation & covariance matrix from live Yahoo Finance monthly history
 * (with asset-class factor fallback) and optimizes Max-Sharpe, Min-Volatility, and Risk-Parity weights.
 */
export function optimizePortfolio(
  holdings: Holding[],
  riskFreeRate = 0.042,
  liveHistory?: Record<string, Record<string, number>> | null
): PortfolioOptimizationResult {
  const uniqueMap = new Map<string, Holding>();
  for (const h of holdings) {
    const t = h.ticker.trim().toUpperCase();
    if (t && !uniqueMap.has(t)) uniqueMap.set(t, h);
  }
  const uniqueHoldings = Array.from(uniqueMap.values());
  const tickers = uniqueHoldings.map((h) => h.ticker.trim().toUpperCase());
  const n = tickers.length;

  if (n === 0) {
    return {
      tickers: [],
      correlationMatrix: [],
      strategies: [],
      dataSource: "Empty Portfolio",
    };
  }

  let corr: number[][] = [];
  let cov: number[][] = [];
  let expRets: number[] = [];
  let vols: number[] = [];
  let dataSource = "Asset-Class Factor Model (Offline Baseline)";

  // Attempt empirical covariance from live monthly history
  let usedLive = false;
  if (liveHistory && tickers.every((t) => liveHistory[t] && Object.keys(liveHistory[t]).length >= 12)) {
    let commonDates = Object.keys(liveHistory[tickers[0]]).sort();
    for (let i = 1; i < n; i++) {
      const set = new Set(Object.keys(liveHistory[tickers[i]]));
      commonDates = commonDates.filter((d) => set.has(d));
    }
    if (commonDates.length >= 12) {
      usedLive = true;
      dataSource = `Empirical Yahoo Finance Covariance (${commonDates.length - 1} mos)`;
      const monthlyRets: number[][] = tickers.map((t) => {
        const arr: number[] = [];
        for (let k = 1; k < commonDates.length; k++) {
          arr.push(liveHistory[t][commonDates[k]] / liveHistory[t][commonDates[k - 1]] - 1);
        }
        return arr;
      });
      const mLen = monthlyRets[0].length;
      const means = monthlyRets.map((r) => r.reduce((s, v) => s + v, 0) / mLen);
      expRets = means.map((mu) => Math.min(Math.max(mu * 12, 0.02), 0.22));

      cov = Array.from({ length: n }, () => new Array<number>(n).fill(0));
      corr = Array.from({ length: n }, () => new Array<number>(n).fill(0));
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          let sum = 0;
          for (let k = 0; k < mLen; k++) {
            sum += (monthlyRets[i][k] - means[i]) * (monthlyRets[j][k] - means[j]);
          }
          cov[i][j] = (sum / Math.max(mLen - 1, 1)) * 12;
        }
      }
      vols = cov.map((row, i) => Math.sqrt(Math.max(row[i], 1e-6)));
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          corr[i][j] = round2(
            Math.min(Math.max(cov[i][j] / Math.max(vols[i] * vols[j], 1e-6), -1), 1)
          );
        }
      }
    }
  }

  if (!usedLive) {
    const fb = buildFallbackCorrelation(uniqueHoldings);
    corr = fb.corr.map((row) => row.map((v) => round2(v)));
    vols = fb.vols;
    expRets = fb.expRets;
    cov = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (__, j) => corr[i][j] * vols[i] * vols[j])
    );
  }

  // 1. Risk Parity (inverse volatility weights)
  const invVols = vols.map((v) => 1 / Math.max(v, 0.01));
  const sumInv = invVols.reduce((a, b) => a + b, 0);
  const rpWeights = invVols.map((iv) => iv / sumInv);

  // 2. Seeded Monte Carlo Simplex Search for Max-Sharpe & Min-Volatility (fast & constraint-safe)
  const rand = createPrng(2026);
  let bestSharpeW = [...rpWeights];
  let bestSharpe = portfolioStats(bestSharpeW, expRets, cov, riskFreeRate).sharpe;

  let bestMinVolW = [...rpWeights];
  let bestMinVol = portfolioStats(bestMinVolW, expRets, cov, riskFreeRate).vol;

  const trials = Math.min(3500, 600 * n);
  for (let t = 0; t < trials; t++) {
    // Exponential draws produce uniform Dirichlet simplex weights
    const raw = new Array<number>(n);
    let s = 0;
    for (let i = 0; i < n; i++) {
      const u = Math.max(rand(), 1e-9);
      raw[i] = -Math.log(u);
      s += raw[i];
    }
    // Cap max single-asset concentration at 55% (when n >= 3) for realistic diversification
    const w = raw.map((v) => v / s);
    if (n >= 3 && Math.max(...w) > 0.55) continue;

    const st = portfolioStats(w, expRets, cov, riskFreeRate);
    if (st.sharpe > bestSharpe) {
      bestSharpe = st.sharpe;
      bestSharpeW = w;
    }
    if (st.vol < bestMinVol) {
      bestMinVol = st.vol;
      bestMinVolW = w;
    }
  }

  const toStrategy = (
    id: OptimizedStrategy["id"],
    label: string,
    description: string,
    w: number[]
  ): OptimizedStrategy => {
    const st = portfolioStats(w, expRets, cov, riskFreeRate);
    const weightsRecord: Record<string, number> = {};
    let running = 0;
    for (let i = 0; i < n; i++) {
      const pct = i === n - 1 ? round2(Math.max(100 - running, 0)) : round2(w[i] * 100);
      running += pct;
      weightsRecord[tickers[i]] = pct;
    }
    return {
      id,
      label,
      description,
      expectedReturnPct: round2(st.ret * 100),
      volatilityPct: round2(st.vol * 100),
      sharpeRatio: round2(st.sharpe),
      weights: weightsRecord,
    };
  };

  return {
    tickers,
    correlationMatrix: corr,
    strategies: [
      toStrategy(
        "max_sharpe",
        "Max-Sharpe (Tangency)",
        "Maximizes expected return per unit of portfolio volatility.",
        bestSharpeW
      ),
      toStrategy(
        "risk_parity",
        "Risk Parity (Inverse Vol)",
        "Balances risk contribution across holdings so no single volatile asset dominates.",
        rpWeights
      ),
      toStrategy(
        "min_vol",
        "Minimum Volatility",
        "Minimizes overall portfolio variance for capital preservation.",
        bestMinVolW
      ),
    ],
    dataSource,
  };
}
