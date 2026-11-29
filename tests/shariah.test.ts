import { describe, expect, it } from "vitest";
import {
  auditPortfolioShariah,
  calculatePortfolioZakat,
  checkHalalTradeGate,
  recommendHalalDividendGrowth,
  screenTickerShariah,
  type ShariahStandard,
} from "@/lib/finance/shariah";
import { analyzeTaxLossHarvesting } from "@/lib/finance/tax";
import type { Holding } from "@/types/finance";

const SAMPLE_HOLDINGS: Holding[] = [
  {
    id: "1",
    ticker: "HLAL",
    name: "Wahed FTSE USA Shariah ETF",
    assetClass: "US Equity",
    accountType: "Taxable",
    shares: 100,
    costBasisPerShare: 50,
    currentPrice: 56.4,
    targetWeight: 40,
    daysHeld: 400,
    zakatCategory: "long_term_equity",
  },
  {
    id: "2",
    ticker: "JPM",
    name: "JPMorgan Chase",
    assetClass: "US Equity",
    accountType: "Taxable",
    shares: 20,
    costBasisPerShare: 210,
    currentPrice: 180,
    targetWeight: 30,
    daysHeld: 200,
    zakatCategory: "long_term_equity",
  },
  {
    id: "3",
    ticker: "BND",
    name: "Vanguard Total Bond Market ETF",
    assetClass: "Fixed Income",
    accountType: "Taxable",
    shares: 50,
    costBasisPerShare: 85,
    currentPrice: 72,
    targetWeight: 30,
    daysHeld: 500,
    zakatCategory: "long_term_equity",
  },
];

describe("Shariah Screening & Islamic Finance Engine", () => {
  it("passes certified Shariah ETFs (HLAL, SPUS, UMMA, SPSK) across all 5 standards", () => {
    const standards: ShariahStandard[] = ["AAOIFI", "DJIM", "MSCI", "SP", "FTSE"];
    for (const std of standards) {
      for (const ticker of ["HLAL", "SPUS", "UMMA", "SPSK"]) {
        const res = screenTickerShariah(ticker, std);
        expect(res.status).toBe("COMPLIANT");
        expect(res.certifiedShariahEtf).toBe(true);
      }
    }
  });

  it("flags conventional banks (JPM) and bond ETFs (BND) as NON_COMPLIANT", () => {
    expect(screenTickerShariah("JPM", "AAOIFI").status).toBe("NON_COMPLIANT");
    expect(screenTickerShariah("BND", "AAOIFI").status).toBe("NON_COMPLIANT");
  });

  it("flags high-debt equity when debt/marketCap >= 30% under AAOIFI", () => {
    const res = screenTickerShariah("ACME", "AAOIFI", {
      ticker: "ACME",
      name: "Acme Industrials",
      sector: "Industrials",
      assetType: "Equity",
      price: 100,
      marketCap: 10_000_000_000,
      totalDebt: 3_500_000_000, // 35% > 30%
      totalCash: 500_000_000,
      totalRevenue: 2_000_000_000,
      interestIncomeEstimate: 10_000_000,
    });
    expect(res.status).toBe("NON_COMPLIANT");
    expect(res.ratios.find((r) => r.id === "debt")?.passed).toBe(false);
  });

  it("flags cash-rich IPO stock when interest income is missing and imputed cash interest >= 5%", () => {
    const res = screenTickerShariah("ANT", "AAOIFI", {
      ticker: "ANT",
      name: "Anthropic PBC",
      sector: "Technology",
      assetType: "Equity",
      price: 120,
      marketCap: 150_000_000_000,
      totalDebt: 2_000_000_000,
      totalCash: 25_000_000_000, // ~4% yield = $1B > 5% of $4B revenue!
      totalRevenue: 4_000_000_000,
      interestIncomeEstimate: null,
    });
    expect(res.status).toBe("NON_COMPLIANT");
    expect(res.ratios.find((r) => r.id === "impure")?.passed).toBe(false);
  });

  it("audits portfolio and recommends Wahed/SP Funds swaps for flagged holdings", () => {
    const audit = auditPortfolioShariah(SAMPLE_HOLDINGS, "AAOIFI");
    expect(audit.compliantValue).toBeCloseTo(5640, 1);
    expect(audit.nonCompliantValue).toBeCloseTo(7200, 1);
    const bndRow = audit.holdings.find((h) => h.ticker === "BND");
    expect(bndRow?.suggestedAction).toBe("SELL_AND_REPLACE");
    expect(bndRow?.alternatives.some((a) => a.ticker === "SPSK")).toBe(true);
    const picks = recommendHalalDividendGrowth([], 12);
    expect(picks.some((p) => p.ticker === "HLAL")).toBe(true);
    expect(picks.some((p) => p.ticker === "SPUS")).toBe(true);
  });

  it("calculates Zakat & Nisab accurately for long-term investor vs active trader", () => {
    const longTerm = calculatePortfolioZakat({
      holdings: SAMPLE_HOLDINGS,
      method: "long_term_investor",
      longTermZakatableRatio: 0.3,
      goldPricePerOz: 2650,
    });
    const active = calculatePortfolioZakat({
      holdings: SAMPLE_HOLDINGS,
      method: "active_trader",
      goldPricePerOz: 2650,
    });
    expect(active.zakatableValue).toBeGreaterThan(longTerm.zakatableValue);
    expect(active.aboveGoldNisab).toBe(true);
    expect(active.zakatDueUsd).toBeCloseTo(active.zakatableValue * 0.025, 2);
  });

  it("enforces Halal Pre-Trade Gate (blocks non-compliant BUY & options, always allows SELL)", () => {
    expect(checkHalalTradeGate({ ticker: "JPM", side: "BUY" }).allowed).toBe(false);
    expect(checkHalalTradeGate({ ticker: "JPM", side: "SELL" }).allowed).toBe(true);
    expect(checkHalalTradeGate({ ticker: "HLAL", side: "BUY" }).allowed).toBe(true);
    expect(
      checkHalalTradeGate({ ticker: "MSFT", side: "BUY", assetClass: "option" }).allowed
    ).toBe(false);
  });

  it("suggests Shariah-compliant ETFs in Tax-Loss Harvesting when halalOnly is enabled", () => {
    const tlh = analyzeTaxLossHarvesting({
      holdings: SAMPLE_HOLDINGS,
      marginalTaxRate: 0.32,
      longTermCapGainsRate: 0.15,
      minLossThreshold: 200,
      halalOnly: true,
    });
    const bndOpp = tlh.opportunities.find((o) => o.ticker === "BND");
    expect(bndOpp?.suggestedReplacement).toBe("SPSK");
    const jpmOpp = tlh.opportunities.find((o) => o.ticker === "JPM");
    expect(jpmOpp?.suggestedReplacement).toBe("HLAL");
  });
});
