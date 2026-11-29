/**
 * Advanced Islamic Finance & Portfolio Insights Engine (Pure TS).
 * - Halal Dividend Income Calendar & 10-Year DRIP Snowball
 * - ETF Look-Through Overlap & Hidden Concentration X-Ray
 * - Shariah Compliance Drift Tracker & 90-Day Scholarly Grace Timer
 * - Annual Dividend Purification Ledger
 * - 30-Second Starter Halal Portfolio Wizard
 */

import { getCatalogAsset } from "@/lib/data/marketCatalog";
import { round2 } from "@/lib/finance/prng";
import {
  HALAL_DIVIDEND_GROWTH_UNIVERSE,
  type PortfolioShariahAudit,
  type ShariahStatus,
} from "@/lib/finance/shariah";
import type { Holding, PortfolioConfig } from "@/types/finance";

// ---------------------------------------------------------------------------
// 1. Halal Dividend Income Calendar & 10-Year DRIP Snowball
// ---------------------------------------------------------------------------
const MONTH_LABELS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

// Typical dividend payout months (1-indexed)
const PAYOUT_SCHEDULE: Record<string, number[]> = {
  SPSK: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], // Monthly Sukuk
  SPRE: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], // Monthly REIT
  SPUS: [3, 6, 9, 12],
  HLAL: [3, 6, 9, 12],
  UMMA: [6, 12],
  MSFT: [3, 6, 9, 12],
  JNJ: [3, 6, 9, 12],
  XOM: [3, 6, 9, 12],
  AVGO: [3, 6, 9, 12],
  HD: [3, 6, 9, 12],
  AAPL: [2, 5, 8, 11],
  PG: [2, 5, 8, 11],
  ABBV: [2, 5, 8, 11],
};

export interface MonthlyDividendPoint {
  month: string;
  monthIndex: number;
  amountUsd: number;
  payers: string[];
}

export interface DripSnowballPoint {
  year: number;
  portfolioValue: number;
  annualDividends: number;
}

export interface DividendCalendarResult {
  months: MonthlyDividendPoint[];
  annualTotalUsd: number;
  monthlyAverageUsd: number;
  weightedYieldPct: number;
  dripSnowball: DripSnowballPoint[];
}

export function buildHalalDividendCalendar(
  holdings: Holding[],
  dripYears = 10,
  monthlyContributionUsd = 0,
  assumedPriceGrowthRate = 0.065,
  assumedDividendGrowthRate = 0.05
): DividendCalendarResult {
  const buckets = MONTH_LABELS.map((m, i) => ({
    month: m,
    monthIndex: i + 1,
    amountUsd: 0,
    payers: [] as string[],
  }));

  let totalPortfolioValue = 0;
  let annualTotal = 0;

  for (const h of holdings) {
    const sym = h.ticker.trim().toUpperCase();
    const halalMeta = HALAL_DIVIDEND_GROWTH_UNIVERSE.find((u) => u.ticker === sym);
    const catMeta = getCatalogAsset(sym);
    const price = h.currentPrice && h.currentPrice > 0 ? h.currentPrice : halalMeta?.price ?? catMeta.price;
    const mv = h.shares * price;
    totalPortfolioValue += mv;

    const divYield = halalMeta?.dividendYield ?? catMeta.dividendYield ?? 0;
    if (divYield <= 0 || mv <= 0) continue;

    const annualDiv = mv * divYield;
    annualTotal += annualDiv;

    const schedule = PAYOUT_SCHEDULE[sym] ?? [3, 6, 9, 12];
    const perPayout = annualDiv / schedule.length;
    for (const mIdx of schedule) {
      const b = buckets[mIdx - 1];
      if (b) {
        b.amountUsd = round2(b.amountUsd + perPayout);
        if (!b.payers.includes(sym)) b.payers.push(sym);
      }
    }
  }

  const weightedYield = totalPortfolioValue > 0 ? annualTotal / totalPortfolioValue : 0;

  // Project 10-year DRIP snowball
  const dripSnowball: DripSnowballPoint[] = [];
  let val = totalPortfolioValue;
  let effYield = weightedYield > 0 ? weightedYield : 0.015;
  for (let yr = 1; yr <= dripYears; yr++) {
    const annDiv = val * effYield;
    dripSnowball.push({
      year: yr,
      portfolioValue: round2(val),
      annualDividends: round2(annDiv),
    });
    // Reinvest dividends + monthly contributions + price growth
    val = val * (1 + assumedPriceGrowthRate) + annDiv + monthlyContributionUsd * 12;
    effYield = Math.min(effYield * (1 + assumedDividendGrowthRate * 0.25), 0.08);
  }

  return {
    months: buckets,
    annualTotalUsd: round2(annualTotal),
    monthlyAverageUsd: round2(annualTotal / 12),
    weightedYieldPct: round2(weightedYield * 100),
    dripSnowball,
  };
}

// ---------------------------------------------------------------------------
// 2. ETF Look-Through Overlap & Hidden Concentration X-Ray
// ---------------------------------------------------------------------------
// Approximate top look-through weights (decimal) for popular US & Shariah ETFs
const ETF_LOOKTHROUGH: Record<string, Record<string, number>> = {
  SPUS: { MSFT: 0.095, AAPL: 0.09, NVDA: 0.095, AVGO: 0.04, TSLA: 0.032, META: 0.035, GOOGL: 0.032, XOM: 0.025, JNJ: 0.022, PG: 0.02 },
  HLAL: { MSFT: 0.105, AAPL: 0.098, NVDA: 0.092, AVGO: 0.042, TSLA: 0.034, XOM: 0.028, JNJ: 0.025, PG: 0.022, HD: 0.02 },
  VOO: { MSFT: 0.068, AAPL: 0.07, NVDA: 0.065, AMZN: 0.038, META: 0.026, GOOGL: 0.036, AVGO: 0.018 },
  SPY: { MSFT: 0.068, AAPL: 0.07, NVDA: 0.065, AMZN: 0.038, META: 0.026, GOOGL: 0.036, AVGO: 0.018 },
  VTI: { MSFT: 0.06, AAPL: 0.062, NVDA: 0.058, AMZN: 0.033, META: 0.022, GOOGL: 0.03 },
  QQQ: { MSFT: 0.085, AAPL: 0.09, NVDA: 0.082, AVGO: 0.052, AMZN: 0.052, META: 0.048, TSLA: 0.035 },
  UMMA: { TSM: 0.06, ASML: 0.045, NOVO: 0.04, SAP: 0.035, AZN: 0.03 },
};

export interface OverlapExposureItem {
  ticker: string;
  effectiveWeightPct: number;
  directWeightPct: number;
  etfLookthroughPct: number;
  sources: string[];
  warning: boolean;
}

export interface EtfOverlapResult {
  exposures: OverlapExposureItem[];
  top5CombinedPct: number;
  hasHiddenConcentration: boolean;
  summary: string;
  diversificationSuggestions: string[];
}

export function analyzeEtfOverlap(holdings: Holding[]): EtfOverlapResult {
  const totalValue = holdings.reduce((sum, h) => {
    const meta = getCatalogAsset(h.ticker);
    const px = h.currentPrice && h.currentPrice > 0 ? h.currentPrice : meta.price;
    return sum + h.shares * px;
  }, 0);

  if (totalValue <= 0) {
    return {
      exposures: [],
      top5CombinedPct: 0,
      hasHiddenConcentration: false,
      summary: "Add holdings to analyze look-through ETF overlap.",
      diversificationSuggestions: [],
    };
  }

  const map = new Map<
    string,
    { direct: number; etf: number; sources: Set<string> }
  >();

  const ensure = (sym: string) => {
    let entry = map.get(sym);
    if (!entry) {
      entry = { direct: 0, etf: 0, sources: new Set<string>() };
      map.set(sym, entry);
    }
    return entry;
  };

  const heldTickers = new Set<string>();

  for (const h of holdings) {
    const sym = h.ticker.trim().toUpperCase();
    heldTickers.add(sym);
    const meta = getCatalogAsset(sym);
    const px = h.currentPrice && h.currentPrice > 0 ? h.currentPrice : meta.price;
    const w = (h.shares * px) / totalValue;

    const lookthrough = ETF_LOOKTHROUGH[sym];
    if (lookthrough) {
      for (const [subSym, subW] of Object.entries(lookthrough)) {
        const e = ensure(subSym);
        e.etf += w * subW;
        e.sources.add(sym);
      }
    } else {
      const e = ensure(sym);
      e.direct += w;
      e.sources.add("Direct");
    }
  }

  const exposures: OverlapExposureItem[] = Array.from(map.entries())
    .map(([ticker, v]) => {
      const effPct = round2((v.direct + v.etf) * 100);
      return {
        ticker,
        effectiveWeightPct: effPct,
        directWeightPct: round2(v.direct * 100),
        etfLookthroughPct: round2(v.etf * 100),
        sources: Array.from(v.sources),
        warning: effPct >= 12 || (v.direct > 0 && v.etf > 0.02 && effPct >= 8),
      };
    })
    .filter((x) => x.effectiveWeightPct >= 1.0)
    .sort((a, b) => b.effectiveWeightPct - a.effectiveWeightPct)
    .slice(0, 10);

  const top5CombinedPct = round2(
    exposures.slice(0, 5).reduce((s, e) => s + e.effectiveWeightPct, 0)
  );
  const hasHiddenConcentration =
    top5CombinedPct >= 35 || exposures.some((e) => e.warning);

  const suggestions: string[] = [];
  if (!heldTickers.has("UMMA")) suggestions.push("UMMA (Wahed International Shariah ETF)");
  if (!heldTickers.has("SPSK")) suggestions.push("SPSK (SP Funds Global Sukuk Income)");
  if (!heldTickers.has("GLD") && !heldTickers.has("IAU")) suggestions.push("GLD (Physical Gold Hedge)");
  if (!heldTickers.has("JNJ")) suggestions.push("JNJ (Defensive Healthcare Dividend King)");

  const summary = hasHiddenConcentration
    ? `Hidden concentration detected: your top 5 underlying companies make up ${top5CombinedPct}% of total equity exposure across direct stocks and ETFs.`
    : `Well-spread underlying exposure: top 5 look-through positions total ${top5CombinedPct}%.`;

  return {
    exposures,
    top5CombinedPct,
    hasHiddenConcentration,
    summary,
    diversificationSuggestions: suggestions.slice(0, 3),
  };
}

// ---------------------------------------------------------------------------
// 3. Compliance Drift Tracker & 90-Day Scholarly Grace Period Timer
// ---------------------------------------------------------------------------
export interface DriftRecord {
  ticker: string;
  previousStatus: ShariahStatus | null;
  currentStatus: ShariahStatus;
  firstFlaggedAt: string; // ISO
  daysElapsed: number;
  graceDaysRemaining: number; // 90-day scholarly window
  isNewDrift: boolean;
}

const DRIFT_STORAGE_KEY = "invest-advisor_shariah_drift_v1";

interface StoredDriftState {
  lastStatusByTicker: Record<string, ShariahStatus>;
  firstFlaggedByTicker: Record<string, string>;
}

export function loadDriftState(): StoredDriftState {
  if (typeof window === "undefined") {
    return { lastStatusByTicker: {}, firstFlaggedByTicker: {} };
  }
  try {
    const raw = window.localStorage.getItem(DRIFT_STORAGE_KEY);
    return raw
      ? (JSON.parse(raw) as StoredDriftState)
      : { lastStatusByTicker: {}, firstFlaggedByTicker: {} };
  } catch {
    return { lastStatusByTicker: {}, firstFlaggedByTicker: {} };
  }
}

export function evaluateComplianceDrift(
  audit: PortfolioShariahAudit,
  stored: StoredDriftState,
  nowMs = Date.now()
): { records: DriftRecord[]; nextState: StoredDriftState } {
  const nextStatus: Record<string, ShariahStatus> = { ...stored.lastStatusByTicker };
  const nextFlagged: Record<string, string> = { ...stored.firstFlaggedByTicker };
  const records: DriftRecord[] = [];
  const nowIso = new Date(nowMs).toISOString();

  for (const h of audit.holdings) {
    const prev = stored.lastStatusByTicker[h.ticker] ?? null;
    const curr = h.screen.status;
    nextStatus[h.ticker] = curr;

    if (curr === "COMPLIANT") {
      delete nextFlagged[h.ticker];
      continue;
    }

    const firstFlagged = stored.firstFlaggedByTicker[h.ticker] ?? nowIso;
    nextFlagged[h.ticker] = firstFlagged;
    const daysElapsed = Math.max(
      0,
      Math.floor((nowMs - Date.parse(firstFlagged)) / 86_400_000)
    );
    const graceDaysRemaining = Math.max(0, 90 - daysElapsed);
    const isNewDrift = prev === "COMPLIANT";

    records.push({
      ticker: h.ticker,
      previousStatus: prev,
      currentStatus: curr,
      firstFlaggedAt: firstFlagged,
      daysElapsed,
      graceDaysRemaining,
      isNewDrift,
    });
  }

  return {
    records,
    nextState: {
      lastStatusByTicker: nextStatus,
      firstFlaggedByTicker: nextFlagged,
    },
  };
}

export function saveDriftState(state: StoredDriftState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DRIFT_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

// ---------------------------------------------------------------------------
// 4. Annual Dividend Purification Ledger
// ---------------------------------------------------------------------------
export interface PurificationLedgerEntry {
  id: string;
  date: string;
  ticker: string;
  dividendReceivedUsd: number;
  impurePct: number;
  purificationOwedUsd: number;
  purified: boolean;
  charityNote?: string;
}

const LEDGER_STORAGE_KEY = "invest-advisor_purification_ledger_v1";

export function loadPurificationLedger(): PurificationLedgerEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LEDGER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PurificationLedgerEntry[]) : [];
  } catch {
    return [];
  }
}

export function savePurificationLedger(entries: PurificationLedgerEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore
  }
}

export function createPurificationEntry(params: {
  ticker: string;
  dividendReceivedUsd: number;
  impurePct: number;
  charityNote?: string;
}): PurificationLedgerEntry {
  const owed = round2(params.dividendReceivedUsd * (params.impurePct / 100));
  return {
    id: `pur-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    date: new Date().toISOString().slice(0, 10),
    ticker: params.ticker.trim().toUpperCase(),
    dividendReceivedUsd: round2(params.dividendReceivedUsd),
    impurePct: round2(params.impurePct),
    purificationOwedUsd: owed,
    purified: false,
    charityNote: params.charityNote?.trim() || "",
  };
}

// ---------------------------------------------------------------------------
// 5. 30-Second Starter Halal Portfolio Wizard
// ---------------------------------------------------------------------------
export type StarterGoal = "growth" | "dividend_income" | "retirement";
export type StarterRisk = "calm" | "balanced" | "aggressive";

export function buildStarterHalalPortfolio(params: {
  goal: StarterGoal;
  riskComfort: StarterRisk;
  initialBudgetUsd: number;
}): PortfolioConfig {
  const budget = Math.max(500, params.initialBudgetUsd || 10_000);

  let weights: Array<{
    ticker: string;
    name: string;
    assetClass: Holding["assetClass"];
    weightPct: number;
    zakatCategory: Holding["zakatCategory"];
  }>;

  if (params.goal === "dividend_income") {
    weights =
      params.riskComfort === "calm"
        ? [
            { ticker: "SPSK", name: "SP Funds Global Sukuk ETF", assetClass: "Fixed Income", weightPct: 40, zakatCategory: "long_term_equity" },
            { ticker: "HLAL", name: "Wahed FTSE USA Shariah ETF", assetClass: "US Equity", weightPct: 25, zakatCategory: "long_term_equity" },
            { ticker: "JNJ", name: "Johnson & Johnson", assetClass: "US Equity", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "XOM", name: "Exxon Mobil Corporation", assetClass: "US Equity", weightPct: 10, zakatCategory: "long_term_equity" },
            { ticker: "UMMA", name: "Wahed DJ Islamic World ETF", assetClass: "International Equity", weightPct: 10, zakatCategory: "long_term_equity" },
          ]
        : [
            { ticker: "HLAL", name: "Wahed FTSE USA Shariah ETF", assetClass: "US Equity", weightPct: 30, zakatCategory: "long_term_equity" },
            { ticker: "SPSK", name: "SP Funds Global Sukuk ETF", assetClass: "Fixed Income", weightPct: 20, zakatCategory: "long_term_equity" },
            { ticker: "JNJ", name: "Johnson & Johnson", assetClass: "US Equity", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "XOM", name: "Exxon Mobil Corporation", assetClass: "US Equity", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "PG", name: "Procter & Gamble Co.", assetClass: "US Equity", weightPct: 10, zakatCategory: "long_term_equity" },
            { ticker: "UMMA", name: "Wahed DJ Islamic World ETF", assetClass: "International Equity", weightPct: 10, zakatCategory: "long_term_equity" },
          ];
  } else if (params.goal === "retirement") {
    weights =
      params.riskComfort === "calm"
        ? [
            { ticker: "SPUS", name: "SP Funds S&P 500 Sharia ETF", assetClass: "US Equity", weightPct: 35, zakatCategory: "long_term_equity" },
            { ticker: "SPSK", name: "SP Funds Global Sukuk ETF", assetClass: "Fixed Income", weightPct: 35, zakatCategory: "long_term_equity" },
            { ticker: "UMMA", name: "Wahed DJ Islamic World ETF", assetClass: "International Equity", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "GLD", name: "SPDR Gold Shares", assetClass: "Commodities", weightPct: 15, zakatCategory: "gold_silver" },
          ]
        : [
            { ticker: "SPUS", name: "SP Funds S&P 500 Sharia ETF", assetClass: "US Equity", weightPct: 45, zakatCategory: "long_term_equity" },
            { ticker: "HLAL", name: "Wahed FTSE USA Shariah ETF", assetClass: "US Equity", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "UMMA", name: "Wahed DJ Islamic World ETF", assetClass: "International Equity", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "SPSK", name: "SP Funds Global Sukuk ETF", assetClass: "Fixed Income", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "GLD", name: "SPDR Gold Shares", assetClass: "Commodities", weightPct: 10, zakatCategory: "gold_silver" },
          ];
  } else {
    // Growth
    weights =
      params.riskComfort === "aggressive"
        ? [
            { ticker: "SPUS", name: "SP Funds S&P 500 Sharia ETF", assetClass: "US Equity", weightPct: 45, zakatCategory: "long_term_equity" },
            { ticker: "HLAL", name: "Wahed FTSE USA Shariah ETF", assetClass: "US Equity", weightPct: 20, zakatCategory: "long_term_equity" },
            { ticker: "MSFT", name: "Microsoft Corporation", assetClass: "US Equity", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "AVGO", name: "Broadcom Inc.", assetClass: "US Equity", weightPct: 10, zakatCategory: "long_term_equity" },
            { ticker: "UMMA", name: "Wahed DJ Islamic World ETF", assetClass: "International Equity", weightPct: 10, zakatCategory: "long_term_equity" },
          ]
        : [
            { ticker: "SPUS", name: "SP Funds S&P 500 Sharia ETF", assetClass: "US Equity", weightPct: 40, zakatCategory: "long_term_equity" },
            { ticker: "HLAL", name: "Wahed FTSE USA Shariah ETF", assetClass: "US Equity", weightPct: 20, zakatCategory: "long_term_equity" },
            { ticker: "UMMA", name: "Wahed DJ Islamic World ETF", assetClass: "International Equity", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "SPSK", name: "SP Funds Global Sukuk ETF", assetClass: "Fixed Income", weightPct: 15, zakatCategory: "long_term_equity" },
            { ticker: "GLD", name: "SPDR Gold Shares", assetClass: "Commodities", weightPct: 10, zakatCategory: "gold_silver" },
          ];
  }

  const holdings: Holding[] = weights.map((w, idx) => {
    const halalMeta = HALAL_DIVIDEND_GROWTH_UNIVERSE.find((u) => u.ticker === w.ticker);
    const catMeta = getCatalogAsset(w.ticker);
    const price = halalMeta?.price ?? catMeta.price;
    const dollars = budget * (w.weightPct / 100);
    const shares = round2(dollars / Math.max(price, 1));
    return {
      id: `starter-${w.ticker}-${idx}`,
      ticker: w.ticker,
      name: w.name,
      assetClass: w.assetClass,
      accountType: w.ticker === "SPSK" ? "Roth" : "Taxable",
      shares,
      costBasisPerShare: price,
      currentPrice: price,
      targetWeight: w.weightPct,
      daysHeld: 365,
      zakatCategory: w.zakatCategory,
      zakatRatio: w.zakatCategory === "gold_silver" ? 1.0 : 0.3,
    };
  });

  const goalLabel =
    params.goal === "dividend_income"
      ? "Halal Dividend Income"
      : params.goal === "retirement"
      ? "Halal Retirement"
      : "Halal Growth";

  return {
    name: `${goalLabel} (${params.riskComfort[0].toUpperCase()}${params.riskComfort.slice(1)})`,
    holdings,
    cashContribution: 0,
    riskFreeRate: 0.042,
    driftThresholdPct: 2.0,
  };
}
