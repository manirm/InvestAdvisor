import { getCatalogAsset } from "@/lib/data/marketCatalog";
import { round2, round4 } from "@/lib/finance/prng";
import type {
  HarvestOpportunity,
  StrategyTaxOutcome,
  TaxHarvestInput,
  TaxHarvestResult,
  WithdrawalSequenceInput,
  WithdrawalSequenceResult,
} from "@/types/finance";

export const TLH_REPLACEMENTS: Record<string, [string, string]> = {
  VTI: ["ITOT", "Tracks S&P Total Market Index instead of CRSP US Total Market"],
  ITOT: ["SCHB", "Tracks Dow Jones US Broad Stock Market Index"],
  VOO: ["VV", "Large-cap US equity exposure via CRSP US Large Cap Index"],
  SPY: ["VTI", "Broad US equity exposure avoiding identical S&P 500 index"],
  VXUS: ["IXUS", "Tracks MSCI ACWI ex-USA IMI instead of FTSE Global All Cap ex-US"],
  IXUS: ["VXUS", "Tracks FTSE Global All Cap ex-US instead of MSCI"],
  BND: ["AGG", "Broad US investment-grade bonds (confirm index differences with tax advisor)"],
  AGG: ["SCHZ", "Broad US Aggregate bond exposure"],
  VNQ: ["SCHH", "Tracks Dow Jones US Select REIT Index"],
  QQQ: ["VUG", "Large-cap US growth exposure via CRSP US Large Cap Growth"],
  SCHD: ["VYM", "High dividend yield US equity via FTSE High Dividend Yield Index"],
  IWM: ["VB", "US small-cap exposure via CRSP US Small Cap Index"],
  GLD: ["IAU", "Alternative gold bullion trust (confirm wash-sale treatment with CPA)"],
  SPUS: ["HLAL", "Alternative Shariah-compliant US equity ETF tracking FTSE USA Shariah"],
  HLAL: ["SPUS", "Alternative Shariah-compliant US equity ETF tracking S&P 500 Shariah"],
};

export const HALAL_TLH_REPLACEMENTS: Record<string, [string, string]> = {
  SPUS: ["HLAL", "Wahed FTSE USA Shariah ETF (distinct index from S&P 500 Shariah)"],
  HLAL: ["SPUS", "SP Funds S&P 500 Shariah ETF (distinct index from FTSE USA Shariah)"],
  UMMA: ["HLAL", "Shariah US equity exposure (confirm international allocation rebalance after 30 days)"],
  SPSK: ["HLAL", "Shariah-compliant equity alternative (or hold cash for 30 days before repurchasing SPSK)"],
  VTI: ["HLAL", "Shariah-compliant US broad equity replacement (Wahed FTSE USA Shariah)"],
  VOO: ["SPUS", "Shariah-compliant S&P 500 replacement (SP Funds S&P 500 Shariah)"],
  SPY: ["HLAL", "Shariah-compliant US large-cap replacement avoiding identical index"],
  QQQ: ["SPUS", "Shariah-compliant US growth-tilted large-cap replacement"],
  VXUS: ["UMMA", "Wahed Dow Jones Islamic World ETF for Halal international exposure"],
  BND: ["SPSK", "SP Funds Global Sukuk ETF replacing conventional bonds"],
  AGG: ["SPSK", "SP Funds Global Sukuk ETF replacing conventional bonds"],
};

export function analyzeTaxLossHarvesting(input: TaxHarvestInput): TaxHarvestResult {
  const opportunities: HarvestOpportunity[] = [];
  let totalLoss = 0;
  let totalSavings = 0;

  for (const h of input.holdings) {
    if (h.accountType !== "Taxable") continue;
    const t = h.ticker.trim().toUpperCase();
    const meta = getCatalogAsset(t);
    const price = h.currentPrice && h.currentPrice > 0 ? h.currentPrice : meta.price;
    const cb = h.shares * h.costBasisPerShare;
    const mv = h.shares * price;
    const loss = cb - mv;

    if (loss < input.minLossThreshold) continue;

    const isShort = h.daysHeld < 365;
    const rate = isShort ? input.marginalTaxRate : input.longTermCapGainsRate;
    const savings = loss * rate;

    const [repTicker, repNote] = input.halalOnly
      ? HALAL_TLH_REPLACEMENTS[t] ?? [
          h.assetClass === "Fixed Income"
            ? "SPSK"
            : h.assetClass === "International Equity"
            ? "UMMA"
            : t === "HLAL"
            ? "SPUS"
            : "HLAL",
          "Certified Shariah-compliant replacement ETF to preserve market exposure without Riba",
        ]
      : TLH_REPLACEMENTS[t] ?? [
          h.assetClass === "US Equity" ? "VTI" : "VXUS",
          "Broad sector/asset-class ETF proxy to maintain market exposure",
        ];

    opportunities.push({
      ticker: t,
      shares: round4(h.shares),
      costBasis: round2(cb),
      marketValue: round2(mv),
      unrealizedLoss: round2(loss),
      term: isShort ? "Short-Term" : "Long-Term",
      estimatedTaxSavings: round2(savings),
      suggestedReplacement: repTicker,
      replacementNote: repNote,
      washSaleWarning:
        "Avoid repurchasing identical security (including dividend reinvestments) across all accounts for 30 days before/after sale.",
    });

    totalLoss += loss;
    totalSavings += savings;
  }

  opportunities.sort((a, b) => b.estimatedTaxSavings - a.estimatedTaxSavings);

  return {
    totalHarvestableLoss: round2(totalLoss),
    totalEstimatedTaxSavings: round2(totalSavings),
    opportunities,
  };
}

function simulateWithdrawalStrategy(
  input: WithdrawalSequenceInput,
  strategy: "conventional" | "pro_rata" | "bracket_fill"
): StrategyTaxOutcome {
  let taxable = Math.max(input.taxableBalance, 0);
  let deferred = Math.max(input.taxDeferredBalance, 0);
  let roth = Math.max(input.rothBalance, 0);

  let totalTaxes = 0;
  let totalGrossWithdrawn = 0;
  let yearsFunded = 0;

  const realRet = (1 + input.expectedReturn) / (1 + input.inflationRate) - 1;
  const effTaxableRate = input.capGainsTaxRate * input.taxableGainRatio;

  for (let yr = 0; yr < input.years; yr++) {
    const need = input.annualSpending;
    let yrTax = 0;
    let yrGross = 0;

    const drawTaxable = (netTarget: number): number => {
      if (taxable <= 0 || netTarget <= 0) return 0;
      const grossNeeded = netTarget / Math.max(1 - effTaxableRate, 0.1);
      const gross = Math.min(taxable, grossNeeded);
      const tax = gross * effTaxableRate;
      taxable -= gross;
      yrTax += tax;
      yrGross += gross;
      return gross - tax;
    };

    const drawDeferred = (netTarget: number, rate: number): number => {
      if (deferred <= 0 || netTarget <= 0) return 0;
      const grossNeeded = netTarget / Math.max(1 - rate, 0.1);
      const gross = Math.min(deferred, grossNeeded);
      const tax = gross * rate;
      deferred -= gross;
      yrTax += tax;
      yrGross += gross;
      return gross - tax;
    };

    const drawRoth = (netTarget: number): number => {
      if (roth <= 0 || netTarget <= 0) return 0;
      const gross = Math.min(roth, netTarget);
      roth -= gross;
      yrGross += gross;
      return gross;
    };

    let remaining = need;
    if (strategy === "conventional") {
      remaining -= drawTaxable(remaining);
      const deferredRate = Math.min(input.ordinaryTaxRate + (taxable <= 0 ? 0.04 : 0), 0.45);
      remaining -= drawDeferred(remaining, deferredRate);
      remaining -= drawRoth(remaining);
    } else if (strategy === "pro_rata") {
      const totalBal = taxable + deferred + roth;
      if (totalBal > 0) {
        remaining -= drawTaxable(need * (taxable / totalBal));
        remaining -= drawDeferred(need * (deferred / totalBal), input.ordinaryTaxRate);
        remaining -= drawRoth(need * (roth / totalBal));
        if (remaining > 0.01) {
          remaining -= drawTaxable(remaining);
          remaining -= drawDeferred(remaining, input.ordinaryTaxRate);
          remaining -= drawRoth(remaining);
        }
      }
    } else {
      // Tax-Bracket-Fill: fill lower ordinary bracket from Tax-Deferred first, then Taxable, then Roth
      const lowBracketRate = Math.max(input.ordinaryTaxRate - 0.06, 0.1);
      const targetDeferredNet = Math.min(remaining * 0.45, 45000);
      remaining -= drawDeferred(targetDeferredNet, lowBracketRate);
      remaining -= drawTaxable(remaining);
      remaining -= drawRoth(remaining);
      if (remaining > 0.01) {
        remaining -= drawDeferred(remaining, input.ordinaryTaxRate);
      }
    }

    totalTaxes += yrTax;
    totalGrossWithdrawn += yrGross;
    if (remaining <= 1.0) yearsFunded++;

    taxable *= 1 + realRet;
    deferred *= 1 + realRet;
    roth *= 1 + realRet;
  }

  // Approximate after-tax value of remaining balances
  const endingAfterTax =
    taxable * (1 - effTaxableRate * 0.5) +
    deferred * (1 - input.ordinaryTaxRate) +
    roth;

  const effectiveTaxRate = totalGrossWithdrawn > 0 ? (totalTaxes / totalGrossWithdrawn) * 100 : 0;

  const meta = {
    conventional: {
      name: "Conventional (Taxable → Deferred → Roth)",
      desc: "Defers ordinary income taxes early, but can trigger higher RMD brackets later.",
    },
    pro_rata: {
      name: "Pro-Rata Proportional",
      desc: "Draws proportionally across all three tax buckets every year to smooth marginal rates.",
    },
    bracket_fill: {
      name: "Tax-Bracket-Fill (Optimized Blend)",
      desc: "Fills lower ordinary brackets from Tax-Deferred early, supplemented by Taxable and tax-free Roth.",
    },
  }[strategy];

  return {
    strategyName: meta.name,
    description: meta.desc,
    totalTaxesPaid: round2(totalTaxes),
    endingAfterTaxWealth: round2(Math.max(endingAfterTax, 0)),
    yearsFunded,
    effectiveTaxRate: round2(effectiveTaxRate),
  };
}

export function compareWithdrawalStrategies(
  input: WithdrawalSequenceInput
): WithdrawalSequenceResult {
  const strategies = [
    simulateWithdrawalStrategy(input, "conventional"),
    simulateWithdrawalStrategy(input, "pro_rata"),
    simulateWithdrawalStrategy(input, "bracket_fill"),
  ];

  const sortedByWealth = [...strategies].sort(
    (a, b) => b.endingAfterTaxWealth - a.endingAfterTaxWealth
  );
  const taxes = strategies.map((s) => s.totalTaxesPaid);
  const minTax = Math.min(...taxes);
  const maxTax = Math.max(...taxes);

  return {
    strategies,
    recommendedStrategy: sortedByWealth[0].strategyName,
    taxSavingsVsWorst: round2(maxTax - minTax),
  };
}
