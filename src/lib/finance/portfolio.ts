import { getCatalogAsset } from "@/lib/data/marketCatalog";
import { round2, round4 } from "@/lib/finance/prng";
import type {
  AccountType,
  HoldingAnalysis,
  PortfolioAnalysis,
  PortfolioConfig,
  RebalanceTrade,
  ZakatCategory,
  ZakatSummary,
} from "@/types/finance";

const DEFAULT_ZAKAT_RATIOS: Record<ZakatCategory, number> = {
  cash_equivalent: 1.0,
  short_term_trade: 1.0,
  long_term_equity: 0.3,
  gold_silver: 1.0,
  exempt: 0.0,
};

export function analyzePortfolio(config: PortfolioConfig): PortfolioAnalysis {
  const holdings = config.holdings.filter((h) => h.ticker.trim().length > 0);

  const enriched = holdings.map((h) => {
    const meta = getCatalogAsset(h.ticker);
    const price = h.currentPrice && h.currentPrice > 0 ? h.currentPrice : meta.price;
    const marketValue = h.shares * price;
    const costBasisTotal = h.shares * h.costBasisPerShare;
    const unrealizedGainLoss = marketValue - costBasisTotal;
    const unrealizedGainLossPct = costBasisTotal > 0 ? (unrealizedGainLoss / costBasisTotal) * 100 : 0;
    const zakatRatio =
      h.zakatRatio !== undefined ? Math.min(Math.max(h.zakatRatio, 0), 1) : DEFAULT_ZAKAT_RATIOS[h.zakatCategory];
    const zakatableValue = marketValue * zakatRatio;

    return {
      holding: h,
      meta,
      price,
      marketValue,
      costBasisTotal,
      unrealizedGainLoss,
      unrealizedGainLossPct,
      zakatableValue,
    };
  });

  const totalValue = enriched.reduce((sum, item) => sum + item.marketValue, 0);
  const totalCostBasis = enriched.reduce((sum, item) => sum + item.costBasisTotal, 0);
  const totalUnrealizedGain = totalValue - totalCostBasis;
  const totalUnrealizedGainPct = totalCostBasis > 0 ? (totalUnrealizedGain / totalCostBasis) * 100 : 0;

  const allocationByClass: Record<string, number> = {};
  const allocationByAccount: Record<string, number> = {};
  const balancesByAccount: Record<AccountType, number> = {
    Taxable: 0,
    "Tax-Deferred": 0,
    Roth: 0,
  };
  const zakatByCategory: Record<ZakatCategory, number> = {
    cash_equivalent: 0,
    short_term_trade: 0,
    long_term_equity: 0,
    gold_silver: 0,
    exempt: 0,
  };

  let weightedReturn = 0;
  let weightedVolLinear = 0;
  let weightedBeta = 0;
  let weightedDivYield = 0;
  let weightedExpense = 0;
  let weightedMaxDd = 0;
  let hhi = 0;

  const holdingAnalyses: HoldingAnalysis[] = enriched.map((item) => {
    const weightDec = totalValue > 0 ? item.marketValue / totalValue : 0;
    const actualWeight = weightDec * 100;
    const driftPct = actualWeight - item.holding.targetWeight;

    allocationByClass[item.holding.assetClass] =
      (allocationByClass[item.holding.assetClass] ?? 0) + actualWeight;
    allocationByAccount[item.holding.accountType] =
      (allocationByAccount[item.holding.accountType] ?? 0) + actualWeight;
    balancesByAccount[item.holding.accountType] += item.marketValue;
    zakatByCategory[item.holding.zakatCategory] += item.zakatableValue;

    // Dampen historical CAGR toward long-run equilibrium for forward expected return
    const expectedRet = Math.min(Math.max(0.5 * item.meta.histCagr5y + 0.5 * 0.08, 0.015), 0.18);
    weightedReturn += weightDec * expectedRet;
    weightedVolLinear += weightDec * item.meta.volatility;
    weightedBeta += weightDec * item.meta.beta;
    weightedDivYield += weightDec * item.meta.dividendYield;
    weightedExpense += weightDec * (item.meta.expenseRatio ?? 0);
    weightedMaxDd += weightDec * item.meta.maxDrawdown;
    hhi += weightDec * weightDec;

    return {
      id: item.holding.id,
      ticker: item.holding.ticker.toUpperCase(),
      name: item.holding.name || item.meta.name,
      assetClass: item.holding.assetClass,
      accountType: item.holding.accountType,
      shares: round4(item.holding.shares),
      price: round2(item.price),
      marketValue: round2(item.marketValue),
      costBasisTotal: round2(item.costBasisTotal),
      unrealizedGainLoss: round2(item.unrealizedGainLoss),
      unrealizedGainLossPct: round2(item.unrealizedGainLossPct),
      actualWeight: round2(actualWeight),
      targetWeight: round2(item.holding.targetWeight),
      driftPct: round2(driftPct),
      zakatCategory: item.holding.zakatCategory,
      zakatableValue: round2(item.zakatableValue),
    };
  });

  // Diversification benefit across multiple asset classes reduces portfolio volatility
  const distinctClasses = Object.keys(allocationByClass).length;
  const diversificationFactor = distinctClasses > 1 ? Math.max(0.76, 1 - (distinctClasses - 1) * 0.045) : 1.0;
  const annualizedVolatility = Math.max(weightedVolLinear * diversificationFactor, 0.005);
  const downsideVol = Math.max(annualizedVolatility * 0.72, 0.004);
  const sharpeRatio = (weightedReturn - config.riskFreeRate) / annualizedVolatility;
  const sortinoRatio = (weightedReturn - config.riskFreeRate) / downsideVol;

  // Rebalance trades with optional cash contribution
  const targetBaseTotal = totalValue + Math.max(config.cashContribution, 0);
  const sumTargetWeights = holdingAnalyses.reduce((s, h) => s + h.targetWeight, 0);

  const rebalanceTrades: RebalanceTrade[] = holdingAnalyses.map((h) => {
    const normalizedTarget = sumTargetWeights > 0 ? (h.targetWeight / sumTargetWeights) * 100 : h.targetWeight;
    const targetDollars = (normalizedTarget / 100) * targetBaseTotal;
    const delta = targetDollars - h.marketValue;
    const absDrift = Math.abs(h.driftPct);

    if (absDrift < config.driftThresholdPct && Math.abs(delta) < Math.max(250, config.cashContribution * 0.05)) {
      return {
        ticker: h.ticker,
        action: "HOLD",
        dollarAmount: 0,
        estimatedShares: 0,
        currentWeight: h.actualWeight,
        targetWeight: round2(normalizedTarget),
        driftPct: h.driftPct,
        reason: `Within ±${config.driftThresholdPct}% drift band`,
      };
    }

    const action: "BUY" | "SELL" = delta >= 0 ? "BUY" : "SELL";
    const dollarAmount = Math.abs(delta);
    const estimatedShares = h.price > 0 ? dollarAmount / h.price : 0;
    const reason =
      action === "BUY"
        ? config.cashContribution > 0
          ? `Deploy cash / underweight by ${Math.abs(h.driftPct).toFixed(1)}%`
          : `Underweight target by ${Math.abs(h.driftPct).toFixed(1)}%`
        : `Overweight target by ${h.driftPct.toFixed(1)}%`;

    return {
      ticker: h.ticker,
      action,
      dollarAmount: round2(dollarAmount),
      estimatedShares: round2(estimatedShares),
      currentWeight: h.actualWeight,
      targetWeight: round2(normalizedTarget),
      driftPct: h.driftPct,
      reason,
    };
  });

  const totalZakatableValue = Object.values(zakatByCategory).reduce((s, v) => s + v, 0);
  const zakatSummary: ZakatSummary = {
    totalZakatableValue: round2(totalZakatableValue),
    estimatedZakatDue: round2(totalZakatableValue * 0.025),
    byCategory: {
      cash_equivalent: round2(zakatByCategory.cash_equivalent),
      short_term_trade: round2(zakatByCategory.short_term_trade),
      long_term_equity: round2(zakatByCategory.long_term_equity),
      gold_silver: round2(zakatByCategory.gold_silver),
      exempt: round2(zakatByCategory.exempt),
    },
  };

  for (const k of Object.keys(allocationByClass)) {
    allocationByClass[k] = round2(allocationByClass[k]);
  }
  for (const k of Object.keys(allocationByAccount)) {
    allocationByAccount[k] = round2(allocationByAccount[k]);
  }

  return {
    name: config.name,
    metrics: {
      totalValue: round2(totalValue),
      totalCostBasis: round2(totalCostBasis),
      totalUnrealizedGain: round2(totalUnrealizedGain),
      totalUnrealizedGainPct: round2(totalUnrealizedGainPct),
      expectedAnnualReturn: round2(weightedReturn * 100),
      annualizedVolatility: round2(annualizedVolatility * 100),
      sharpeRatio: round2(sharpeRatio),
      sortinoRatio: round2(sortinoRatio),
      maxDrawdown: round2(weightedMaxDd * 100),
      portfolioBeta: round2(weightedBeta),
      weightedDividendYield: round2(weightedDivYield * 100),
      weightedExpenseRatio: round4(weightedExpense * 100),
      herfindahlIndex: round4(hhi),
    },
    holdings: holdingAnalyses,
    allocationByClass,
    allocationByAccount,
    balancesByAccount: {
      Taxable: round2(balancesByAccount.Taxable),
      "Tax-Deferred": round2(balancesByAccount["Tax-Deferred"]),
      Roth: round2(balancesByAccount.Roth),
    },
    rebalanceTrades,
    zakatSummary,
    dataSource: "Local Curated Catalog (Offline-First)",
  };
}
