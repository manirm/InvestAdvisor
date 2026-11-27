import { MARKET_CATALOG } from "@/lib/data/marketCatalog";
import { round2 } from "@/lib/finance/prng";
import type { ScreenerInput, ScreenerItem } from "@/types/finance";

const RISK_FREE = 0.042;

export function runScreener(input: ScreenerInput): ScreenerItem[] {
  const q = (input.searchQuery ?? "").trim().toUpperCase();
  const items: ScreenerItem[] = [];

  for (const asset of Object.values(MARKET_CATALOG)) {
    if (input.assetType !== "All" && asset.assetType !== input.assetType) continue;
    if (
      q &&
      !asset.ticker.includes(q) &&
      !asset.name.toUpperCase().includes(q) &&
      !asset.sector.toUpperCase().includes(q)
    ) {
      continue;
    }

    const divPct = asset.dividendYield * 100;
    const expPct = asset.expenseRatio !== null ? asset.expenseRatio * 100 : null;

    if (input.maxPe !== null && asset.peRatio !== null && asset.peRatio > input.maxPe) continue;
    if (input.minDividendYield !== null && divPct < input.minDividendYield) continue;
    if (input.maxBeta !== null && asset.beta > input.maxBeta) continue;
    if (input.maxExpenseRatio !== null && expPct !== null && expPct > input.maxExpenseRatio) continue;

    const sharpe = asset.volatility > 0 ? (asset.histCagr5y - RISK_FREE) / asset.volatility : 0;

    // Composite quality score (0-100): Sharpe + momentum + low cost + dividend + drawdown resilience
    const sharpeScore = Math.min(Math.max((sharpe + 0.2) * 26, 0), 40);
    const returnScore = Math.min(Math.max(asset.return1y * 45, 0), 22);
    const costScore = expPct === null ? 10 : Math.max(0, 14 - expPct * 20);
    const divScore = Math.min(divPct * 3.5, 12);
    const ddScore = Math.max(0, 12 + asset.maxDrawdown * 20);
    const score = Math.min(Math.max(sharpeScore + returnScore + costScore + divScore + ddScore, 0), 100);

    items.push({
      ticker: asset.ticker,
      name: asset.name,
      assetType: asset.assetType,
      assetClass: asset.assetClass,
      sector: asset.sector,
      price: round2(asset.price),
      peRatio: asset.peRatio !== null ? round2(asset.peRatio) : null,
      dividendYield: round2(divPct),
      expenseRatio: expPct !== null ? round2(expPct) : null,
      beta: round2(asset.beta),
      return1y: round2(asset.return1y * 100),
      volatility: round2(asset.volatility * 100),
      sharpe: round2(sharpe),
      maxDrawdown: round2(asset.maxDrawdown * 100),
      score: round2(score),
    });
  }

  items.sort((a, b) => {
    switch (input.sortBy) {
      case "return1y":
        return b.return1y - a.return1y;
      case "sharpe":
        return b.sharpe - a.sharpe;
      case "dividendYield":
        return b.dividendYield - a.dividendYield;
      case "peRatio":
        return (a.peRatio ?? 999) - (b.peRatio ?? 999);
      case "volatility":
        return a.volatility - b.volatility;
      case "score":
      default:
        return b.score - a.score;
    }
  });

  return items;
}
