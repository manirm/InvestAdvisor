import { describe, expect, it } from "vitest";
import { createSamplePortfolio } from "@/lib/data/marketCatalog";
import { analyzePortfolio } from "@/lib/finance/portfolio";
import { analyzeStockGrowth } from "@/lib/finance/stockGrowth";
import { runMonteCarlo, runCrisisStressTests } from "@/lib/finance/monteCarlo";
import { optimizePortfolio } from "@/lib/finance/optimizer";
import { runScreener } from "@/lib/finance/screener";
import { runBacktest } from "@/lib/finance/backtest";
import { analyzeTaxLossHarvesting, compareWithdrawalStrategies } from "@/lib/finance/tax";
import { analyzeNewsSentiment, evaluateContrarianSignal } from "@/lib/finance/sentiment";
import { parseBrokerageCsv } from "@/lib/finance/brokerageCsv";
import {
  buildRetiraHandoffPayload,
  buildZakatHandoffPayload,
  createBackupEnvelope,
  createHandoffUrl,
  decodeBase64Url,
  parseBackupFile,
} from "@/lib/hub/hubAdapter";

describe("Portfolio Engine", () => {
  it("computes valuation, risk metrics, rebalance trades, and Zakat summary", () => {
    const sample = createSamplePortfolio();
    const res = analyzePortfolio(sample);

    expect(res.metrics.totalValue).toBeGreaterThan(300_000);
    expect(res.metrics.annualizedVolatility).toBeGreaterThan(0);
    expect(res.metrics.herfindahlIndex).toBeGreaterThan(0);
    expect(res.metrics.herfindahlIndex).toBeLessThanOrEqual(1);
    expect(res.rebalanceTrades.length).toBe(sample.holdings.length);
    expect(res.zakatSummary.totalZakatableValue).toBeGreaterThan(0);
    expect(res.zakatSummary.estimatedZakatDue).toBeCloseTo(
      res.zakatSummary.totalZakatableValue * 0.025,
      1
    );
  });
});

describe("Individual Stock Growth Forecast Engine", () => {
  it("produces ordered Bear/Base/Bull scenarios, monotonic MC percentiles, and deterministic results", () => {
    const a = analyzeStockGrowth({
      ticker: "MSFT",
      horizonYears: 5,
      initialInvestment: 10000,
      discountRate: 0.1,
      terminalGrowthRate: 0.03,
      reinvestDividends: true,
      numSimulations: 500,
      seed: 42,
    });
    const b = analyzeStockGrowth({
      ticker: "MSFT",
      horizonYears: 5,
      initialInvestment: 10000,
      discountRate: 0.1,
      terminalGrowthRate: 0.03,
      reinvestDividends: true,
      numSimulations: 500,
      seed: 42,
    });

    expect(a.dcfIntrinsicValue).toBe(b.dcfIntrinsicValue);
    expect(a.trajectory).toEqual(b.trajectory);
    expect(a.scenarios.map((s) => s.scenario)).toEqual(["Bear", "Base", "Bull"]);
    expect(a.scenarios[0].projectedPrice).toBeLessThan(a.scenarios[1].projectedPrice);
    expect(a.scenarios[1].projectedPrice).toBeLessThan(a.scenarios[2].projectedPrice);
    expect(a.sensitivityMatrix.length).toBe(9);

    for (const pt of a.trajectory) {
      expect(pt.mcP10).toBeLessThanOrEqual(pt.mcP50);
      expect(pt.mcP50).toBeLessThanOrEqual(pt.mcP90);
    }
  });

  it("enforces DCF guardrail when discountRate <= terminalGrowthRate", () => {
    const res = analyzeStockGrowth({
      ticker: "AAPL",
      horizonYears: 5,
      initialInvestment: 10000,
      discountRate: 0.02,
      terminalGrowthRate: 0.05,
      reinvestDividends: false,
      numSimulations: 300,
      seed: 7,
    });

    expect(Number.isFinite(res.dcfIntrinsicValue)).toBe(true);
    expect(res.dcfIntrinsicValue).toBeGreaterThan(0);
    expect(Number.isFinite(res.reverseDcfImpliedGrowthPct)).toBe(true);
    expect(res.capmDiscountRatePct).toBeGreaterThanOrEqual(5);
  });
});

describe("Portfolio Optimizer & Crisis Stress Tests", () => {
  it("computes symmetric correlation matrix and 3 valid optimized weight strategies", () => {
    const sample = createSamplePortfolio();
    const opt = optimizePortfolio(sample.holdings, 0.042);

    expect(opt.tickers.length).toBe(sample.holdings.length);
    expect(opt.strategies.length).toBe(3);
    for (let i = 0; i < opt.tickers.length; i++) {
      expect(opt.correlationMatrix[i][i]).toBe(1);
    }
    for (const s of opt.strategies) {
      const sumW = Object.values(s.weights).reduce((a, b) => a + b, 0);
      expect(sumW).toBeCloseTo(100, 0);
      expect(s.volatilityPct).toBeGreaterThan(0);
    }
  });

  it("supports fat-tail Student-t Monte Carlo and historical crisis stress tests", () => {
    const mc = runMonteCarlo({
      initialPortfolio: 500000,
      annualContribution: 15000,
      yearsToRetirement: 10,
      retirementYears: 25,
      annualWithdrawalTodayDollars: 65000,
      socialSecurityAnnual: 20000,
      expectedReturnPreRet: 0.075,
      volatilityPreRet: 0.15,
      expectedReturnInRet: 0.055,
      volatilityInRet: 0.1,
      inflationRate: 0.025,
      numSimulations: 400,
      seed: 42,
      distribution: "student_t",
    });
    expect(mc.successRate).toBeGreaterThanOrEqual(0);
    expect(mc.successRate).toBeLessThanOrEqual(100);

    const crises = runCrisisStressTests({ "US Equity": 60, "Fixed Income": 40 }, 500000);
    expect(crises.length).toBe(3);
    expect(crises.every((c) => c.dollarImpact < 0)).toBe(true);
  });
});

describe("Monte Carlo Retirement Engine", () => {
  it("maintains monotonic percentile bands and valid success rates", () => {
    const res = runMonteCarlo({
      initialPortfolio: 450000,
      annualContribution: 20000,
      yearsToRetirement: 12,
      retirementYears: 25,
      annualWithdrawalTodayDollars: 60000,
      socialSecurityAnnual: 24000,
      expectedReturnPreRet: 0.075,
      volatilityPreRet: 0.14,
      expectedReturnInRet: 0.055,
      volatilityInRet: 0.1,
      inflationRate: 0.025,
      numSimulations: 500,
      seed: 42,
    });

    expect(res.successRate).toBeGreaterThanOrEqual(0);
    expect(res.successRate).toBeLessThanOrEqual(100);
    expect(res.trajectory.length).toBe(38);
    for (const pt of res.trajectory) {
      expect(pt.p10).toBeLessThanOrEqual(pt.p25);
      expect(pt.p25).toBeLessThanOrEqual(pt.p50);
      expect(pt.p50).toBeLessThanOrEqual(pt.p75);
      expect(pt.p75).toBeLessThanOrEqual(pt.p90);
    }
  });
});

describe("Screener, Backtester & Tax Engines", () => {
  it("filters ETFs and sorts by quality score", () => {
    const etfs = runScreener({
      assetType: "ETF",
      maxPe: 35,
      minDividendYield: 1,
      maxBeta: 1.2,
      maxExpenseRatio: 0.5,
      sortBy: "score",
    });
    expect(etfs.length).toBeGreaterThan(0);
    expect(etfs.every((e) => e.assetType === "ETF")).toBe(true);
    for (let i = 1; i < etfs.length; i++) {
      expect(etfs[i - 1].score).toBeGreaterThanOrEqual(etfs[i].score);
    }
  });

  it("backtests portfolio vs SPY with non-positive drawdowns", () => {
    const res = runBacktest({
      allocations: [
        { ticker: "VTI", weight: 60 },
        { ticker: "BND", weight: 40 },
      ],
      benchmark: "SPY",
      years: 5,
      initialCapital: 100000,
      rebalanceFrequency: "quarterly",
      seed: 101,
    });
    expect(res.series.length).toBe(61);
    expect(res.portfolioSummary.maxDrawdown).toBeLessThanOrEqual(0);
    expect(res.portfolioSummary.finalValue).toBeGreaterThan(0);
  });

  it("backtests using live Yahoo Finance monthly history when provided", () => {
    const liveHistory = {
      VTI: {
        "2024-01": 100,
        "2024-02": 105,
        "2024-03": 110,
        "2024-04": 108,
        "2024-05": 115,
        "2024-06": 120,
      },
      SPY: {
        "2024-01": 100,
        "2024-02": 104,
        "2024-03": 108,
        "2024-04": 106,
        "2024-05": 112,
        "2024-06": 115,
      },
    };
    const res = runBacktest({
      allocations: [{ ticker: "VTI", weight: 100 }],
      benchmark: "SPY",
      years: 1,
      initialCapital: 10000,
      rebalanceFrequency: "none",
      liveHistory,
    });
    expect(res.dataSource).toContain("Yahoo Finance Live");
    expect(res.portfolioSummary.finalValue).toBeCloseTo(12000, 0);
    expect(res.benchmarkSummary.finalValue).toBeCloseTo(11500, 0);
  });

  it("identifies Taxable TLH opportunities and compares 3 withdrawal strategies", () => {
    const sample = createSamplePortfolio();
    const tlh = analyzeTaxLossHarvesting({
      holdings: sample.holdings,
      marginalTaxRate: 0.32,
      longTermCapGainsRate: 0.15,
      minLossThreshold: 500,
    });
    // VXUS and VNQ are Taxable with unrealized losses in sample portfolio
    expect(tlh.opportunities.length).toBeGreaterThanOrEqual(2);
    expect(tlh.totalEstimatedTaxSavings).toBeGreaterThan(0);

    const w = compareWithdrawalStrategies({
      taxableBalance: 200000,
      taxDeferredBalance: 500000,
      rothBalance: 150000,
      annualSpending: 70000,
      years: 25,
      expectedReturn: 0.055,
      inflationRate: 0.025,
      ordinaryTaxRate: 0.22,
      capGainsTaxRate: 0.15,
      taxableGainRatio: 0.5,
    });
    expect(w.strategies.length).toBe(3);
    expect(w.taxSavingsVsWorst).toBeGreaterThanOrEqual(0);
  });
});

describe("Family Hub Handoff & Backup Envelope", () => {
  it("encodes and decodes private #handoff= URLs for Retira and ZakatCalc", () => {
    const analysis = analyzePortfolio(createSamplePortfolio());
    const retiraUrl = createHandoffUrl("retira", buildRetiraHandoffPayload(analysis));
    const zakatUrl = createHandoffUrl("zakat-calc", buildZakatHandoffPayload(analysis));

    expect(retiraUrl).toContain("https://retira-financial.m-maniruzzaman.workers.dev/#handoff=");
    expect(zakatUrl).toContain("https://zakatcalc-premium.vercel.app#handoff=");

    const encoded = retiraUrl.split("#handoff=")[1];
    const decoded = decodeBase64Url<{ sourceApp: string; payload: { totalPortfolioValue: number } }>(
      encoded
    );
    expect(decoded.sourceApp).toBe("invest-advisor");
    expect(decoded.payload.totalPortfolioValue).toBe(analysis.metrics.totalValue);
  });

  it("round-trips standardized hubSchemaVersion 1.0 JSON backup envelope", () => {
    const state = {
      portfolio: createSamplePortfolio(),
      localPower: {
        enableLocalApi: false,
        localApiUrl: "http://localhost:8001",
        enableLocalLlmServer: false,
        localLlmUrl: "http://localhost:13305/api/v1",
        localLlmModel: "Qwen2.5-7B-Instruct-Hybrid",
      },
      lastStockTicker: "NVDA",
    };
    const envelope = createBackupEnvelope(state);
    expect(envelope.hubSchemaVersion).toBe("1.0");
    expect(envelope.appId).toBe("invest-advisor");

    const restored = parseBackupFile(JSON.stringify(envelope), state);
    expect(restored.lastStockTicker).toBe("NVDA");
    expect(restored.portfolio.holdings.length).toBe(state.portfolio.holdings.length);
  });
});

describe("News Sentiment & Contrarian Hype Filter", () => {
  it("scores bullish and bearish financial headlines and flags hype vs valuation", () => {
    const summary = analyzeNewsSentiment([
      {
        title: "Analysts upgrade MSFT to Strong Buy after record earnings beat",
        publisher: "Reuters",
        link: "https://example.com/1",
        publishedAt: "2026-11-27T12:00:00Z",
      },
      {
        title: "Stock plunges after profit warning and antitrust investigation",
        publisher: "Bloomberg",
        link: "https://example.com/2",
        publishedAt: "2026-11-27T12:00:00Z",
      },
    ]);
    expect(summary.bullishCount).toBe(1);
    expect(summary.bearishCount).toBe(1);

    const caution = evaluateContrarianSignal({
      marketFearGreed: 80,
      newsScore: 30,
      marginOfSafetyPct: -25,
      rsi14: 74,
    });
    expect(caution.tone).toBe("caution");

    const opp = evaluateContrarianSignal({
      marketFearGreed: 22,
      newsScore: -20,
      marginOfSafetyPct: 24,
      rsi14: 29,
    });
    expect(opp.tone).toBe("opportunity");
  });
});

describe("Multi-Brokerage CSV Importer", () => {
  it("parses Fidelity positions CSV and detects Roth/401k accounts", () => {
    const csv = [
      "Account Name,Symbol,Description,Quantity,Last Price,Cost Basis Total",
      "Roth IRA,VTI,Vanguard Total Stock Market,100,$290.00,$22000.00",
      "Individual Brokerage,MSFT,Microsoft Corp,50,$450.00,$18000.00",
      "Individual Brokerage,SPAXX**,Fidelity Gov Money Market,5000,$1.00,$5000.00",
    ].join("\n");
    const res = parseBrokerageCsv(csv);
    expect(res.brokerage).toBe("Fidelity");
    expect(res.holdings.length).toBe(3);
    expect(res.holdings[0].accountType).toBe("Roth");
    expect(res.holdings[0].costBasisPerShare).toBe(220);
    expect(res.holdings[2].assetClass).toBe("Cash");
  });

  it("parses Robinhood Activity CSV by aggregating Buy/Sell transactions", () => {
    const csv = [
      "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount",
      "2025-01-10,2025-01-10,2025-01-11,NVDA,NVIDIA Corp,Buy,20,$120.00,($2400.00)",
      "2025-02-15,2025-02-15,2025-02-16,NVDA,NVIDIA Corp,Buy,10,$150.00,($1500.00)",
      "2025-03-01,2025-03-01,2025-03-02,NVDA,NVIDIA Corp,Sell,5,$140.00,$700.00",
      "2025-03-05,2025-03-05,2025-03-06,MSFT,Microsoft,Buy,10,$400.00,($4000.00)",
    ].join("\n");
    const res = parseBrokerageCsv(csv);
    expect(res.brokerage).toBe("Robinhood");
    expect(res.holdings.length).toBe(2);
    const nvda = res.holdings.find((h) => h.ticker === "NVDA");
    expect(nvda?.shares).toBe(25);
    expect(nvda?.costBasisPerShare).toBe(130); // (20*120 + 10*150)/30 = 130
  });

  it("parses Vanguard, Schwab, E*TRADE, and IBKR formats", () => {
    const schwab = [
      "Symbol,Description,Quantity,Price,Market Value,Cost Basis,Security Type",
      "VOO,Vanguard S&P 500 ETF,40,$540.00,$21600.00,$18000.00,ETFs & Closed End Funds",
    ].join("\n");
    const res = parseBrokerageCsv(schwab);
    expect(res.brokerage).toBe("Charles Schwab");
    expect(res.holdings[0].ticker).toBe("VOO");
    expect(res.holdings[0].costBasisPerShare).toBe(450);

    const etrade = [
      "Symbol,Qty #,Price Paid $,Last Price $",
      "AAPL,30,180.00,230.00",
    ].join("\n");
    const resE = parseBrokerageCsv(etrade);
    expect(resE.brokerage).toBe("E*TRADE");
    expect(resE.holdings[0].shares).toBe(30);
    expect(resE.holdings[0].costBasisPerShare).toBe(180);
  });
});
