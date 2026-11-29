import { describe, expect, it } from "vitest";
import { extractAdvisorTradeIdeas } from "@/lib/ai/advisorEngine";
import { parseBrokerageCsv } from "@/lib/finance/brokerageCsv";
import {
  analyzeEtfOverlap,
  buildHalalDividendCalendar,
  buildStarterHalalPortfolio,
  createPurificationEntry,
  evaluateComplianceDrift,
} from "@/lib/finance/halalInsights";
import { auditPortfolioShariah } from "@/lib/finance/shariah";
import type { Holding } from "@/types/finance";

const TEST_HOLDINGS: Holding[] = [
  {
    id: "1",
    ticker: "SPUS",
    name: "SP Funds S&P 500 Sharia ETF",
    assetClass: "US Equity",
    accountType: "Taxable",
    shares: 100,
    costBasisPerShare: 40,
    currentPrice: 44.2,
    targetWeight: 40,
    daysHeld: 400,
    zakatCategory: "long_term_equity",
  },
  {
    id: "2",
    ticker: "HLAL",
    name: "Wahed FTSE USA Shariah ETF",
    assetClass: "US Equity",
    accountType: "Taxable",
    shares: 80,
    costBasisPerShare: 50,
    currentPrice: 56.4,
    targetWeight: 35,
    daysHeld: 400,
    zakatCategory: "long_term_equity",
  },
  {
    id: "3",
    ticker: "MSFT",
    name: "Microsoft Corporation",
    assetClass: "US Equity",
    accountType: "Taxable",
    shares: 10,
    costBasisPerShare: 380,
    currentPrice: 432.5,
    targetWeight: 15,
    daysHeld: 400,
    zakatCategory: "long_term_equity",
  },
  {
    id: "4",
    ticker: "SPSK",
    name: "SP Funds Global Sukuk ETF",
    assetClass: "Fixed Income",
    accountType: "Roth",
    shares: 100,
    costBasisPerShare: 18,
    currentPrice: 18.1,
    targetWeight: 10,
    daysHeld: 400,
    zakatCategory: "long_term_equity",
  },
];

describe("Halal Insights, Overlap X-Ray, Drift & Starter Wizard", () => {
  it("builds a 12-month Halal dividend calendar with monthly SPSK payouts and 10Y DRIP snowball", () => {
    const cal = buildHalalDividendCalendar(TEST_HOLDINGS, 10, 200);
    expect(cal.months).toHaveLength(12);
    // SPSK pays monthly so every month has positive payout
    expect(cal.months.every((m) => m.amountUsd > 0)).toBe(true);
    expect(cal.annualTotalUsd).toBeGreaterThan(150);
    expect(cal.dripSnowball).toHaveLength(10);
    expect(cal.dripSnowball[9].annualDividends).toBeGreaterThan(cal.dripSnowball[0].annualDividends);
  });

  it("detects hidden MSFT mega-cap concentration across SPUS + HLAL + direct MSFT", () => {
    const overlap = analyzeEtfOverlap(TEST_HOLDINGS);
    const msft = overlap.exposures.find((e) => e.ticker === "MSFT");
    expect(msft).toBeDefined();
    expect(msft!.effectiveWeightPct).toBeGreaterThan(25);
    expect(msft!.directWeightPct).toBeGreaterThan(20);
    expect(msft!.etfLookthroughPct).toBeGreaterThan(4);
    expect(overlap.hasHiddenConcentration).toBe(true);
  });

  it("tracks new Shariah compliance drift and 90-day scholarly grace countdown", () => {
    const holdingsWithJpm: Holding[] = [
      ...TEST_HOLDINGS,
      {
        id: "5",
        ticker: "JPM",
        name: "JPMorgan",
        assetClass: "US Equity",
        accountType: "Taxable",
        shares: 5,
        costBasisPerShare: 200,
        currentPrice: 200,
        targetWeight: 5,
        daysHeld: 100,
        zakatCategory: "long_term_equity",
      },
    ];
    const audit = auditPortfolioShariah(holdingsWithJpm, "AAOIFI");
    const t0 = Date.parse("2026-11-01T00:00:00.000Z");
    const t10 = t0 + 10 * 86_400_000;
    const drift = evaluateComplianceDrift(
      audit,
      {
        lastStatusByTicker: { JPM: "COMPLIANT" },
        firstFlaggedByTicker: { JPM: new Date(t0).toISOString() },
      },
      t10
    );
    const jpmRec = drift.records.find((r) => r.ticker === "JPM");
    expect(jpmRec?.isNewDrift).toBe(true);
    expect(jpmRec?.daysElapsed).toBe(10);
    expect(jpmRec?.graceDaysRemaining).toBe(80);
  });

  it("calculates dividend purification ledger entries accurately", () => {
    const entry = createPurificationEntry({
      ticker: "msft",
      dividendReceivedUsd: 200,
      impurePct: 1.5,
      charityNote: "Local food bank",
    });
    expect(entry.ticker).toBe("MSFT");
    expect(entry.purificationOwedUsd).toBe(3);
    expect(entry.purified).toBe(false);
  });

  it("generates balanced 100%-weight Starter Halal Portfolios across all goals", () => {
    for (const goal of ["dividend_income", "growth", "retirement"] as const) {
      const p = buildStarterHalalPortfolio({
        goal,
        riskComfort: "balanced",
        initialBudgetUsd: 10_000,
      });
      const totalWeight = p.holdings.reduce((s, h) => s + h.targetWeight, 0);
      expect(totalWeight).toBe(100);
      expect(p.holdings.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("extracts structured HITL trade ideas from WebLLM JSON blocks", () => {
    const sampleAnswer = `Here is your plan:\n\`\`\`json\n[{"ticker":"HLAL","side":"BUY","notionalUsd":250,"rationale":"Core Halal ETF"}]\n\`\`\``;
    const ideas = extractAdvisorTradeIdeas(sampleAnswer);
    expect(ideas).toHaveLength(1);
    expect(ideas[0].ticker).toBe("HLAL");
    expect(ideas[0].side).toBe("BUY");
    expect(ideas[0].notionalUsd).toBe(250);
  });

  it("auto-detects M1 Finance and Alight 401(k) CSV exports", () => {
    const m1Csv = [
      "Symbol,Name,Slice,Quantity,Avg. Share Price,Unrealized Gain ($),Market Value",
      "HLAL,Wahed FTSE USA Shariah ETF,US Halal,25,52.00,110.00,1410.00",
    ].join("\n");
    const parsedM1 = parseBrokerageCsv(m1Csv);
    expect(parsedM1.brokerage).toBe("M1 Finance");
    expect(parsedM1.holdings).toHaveLength(1);
    expect(parsedM1.holdings[0].ticker).toBe("HLAL");

    const alightCsv = [
      "Fund Name,Units,Unit Price,Balance",
      "S&P 500 Index Trust,100,250.00,$25000.00",
      "Total International Stock Fund,200,50.00,$10000.00",
      "Stable Value Bond Fund,500,10.00,$5000.00",
    ].join("\n");
    const parsedAlight = parseBrokerageCsv(alightCsv);
    expect(parsedAlight.brokerage).toBe("Alight 401(k)");
    expect(parsedAlight.holdings).toHaveLength(3);
    expect(parsedAlight.holdings[0].ticker).toBe("VOO");
    expect(parsedAlight.holdings[0].accountType).toBe("Tax-Deferred");
    expect(parsedAlight.holdings[1].ticker).toBe("VXUS");
    expect(parsedAlight.holdings[2].ticker).toBe("BND");
  });
});
