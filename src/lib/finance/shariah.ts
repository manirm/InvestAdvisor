import { getCatalogAsset } from "@/lib/data/marketCatalog";
import { round2, round4 } from "@/lib/finance/prng";
import type { Holding } from "@/types/finance";

export type ShariahStandard = "AAOIFI" | "DJIM" | "MSCI" | "SP" | "FTSE";
export type ShariahStatus = "COMPLIANT" | "NON_COMPLIANT" | "QUESTIONABLE";

export interface ShariahFundamentals {
  ticker: string;
  name?: string;
  sector?: string;
  industry?: string;
  businessSummary?: string;
  assetType?: "ETF" | "Equity";
  price?: number | null;
  marketCap?: number | null;
  totalDebt?: number | null;
  totalCash?: number | null;
  totalAssets?: number | null;
  receivables?: number | null;
  totalRevenue?: number | null;
  interestIncomeEstimate?: number | null;
  secEdgarUrl?: string | null;
  secFilingForm?: string | null;
  secFilingDate?: string | null;
  dividendYield?: number | null; // decimal, e.g., 0.015
  peRatio?: number | null;
  histCagr?: number | null; // decimal
  return1y?: number | null; // decimal
  beta?: number | null;
  dataSource?: string;
}

export interface ShariahRatioCheck {
  id: string;
  label: string;
  valuePct: number | null;
  thresholdPct: number;
  passed: boolean;
  detail: string;
}

export interface ShariahScreenResult {
  ticker: string;
  name: string;
  sector: string;
  assetType: "ETF" | "Equity";
  standard: ShariahStandard;
  status: ShariahStatus;
  certifiedShariahEtf: boolean;
  businessPassed: boolean;
  businessFlags: string[];
  ratios: ShariahRatioCheck[];
  purificationPct: number; // percentage of dividend to purify (0-5)
  price: number;
  dividendYieldPct: number;
  histCagrPct: number;
  summary: string;
  dataSource: string;
  secEdgarUrl?: string | null;
  secFilingForm?: string | null;
  secFilingDate?: string | null;
}

export interface HalalAlternative {
  ticker: string;
  name: string;
  assetType: "ETF" | "Equity";
  sector: string;
  certifiedShariahEtf: boolean;
  dividendYieldPct: number;
  histCagrPct: number;
  price: number;
  score: number;
  rationale: string;
}

export interface PortfolioShariahHolding {
  ticker: string;
  name: string;
  shares: number;
  marketValue: number;
  accountType: string;
  screen: ShariahScreenResult;
  annualDividendEst: number;
  annualPurificationEst: number;
  suggestedAction: "KEEP" | "REVIEW" | "SELL_AND_REPLACE";
  alternatives: HalalAlternative[];
}

export interface PortfolioShariahAudit {
  standard: ShariahStandard;
  totalValue: number;
  compliantValue: number;
  nonCompliantValue: number;
  questionableValue: number;
  compliantPct: number;
  totalAnnualPurification: number;
  holdings: PortfolioShariahHolding[];
  topHalalDividendPicks: HalalAlternative[];
}

export interface ZakatNisabResult {
  method: "long_term_investor" | "active_trader";
  goldPricePerOz: number;
  silverPricePerOz: number;
  goldNisabUsd: number;
  silverNisabUsd: number;
  totalPortfolioValue: number;
  zakatableValue: number;
  aboveGoldNisab: boolean;
  aboveSilverNisab: boolean;
  zakatDueUsd: number;
  annualPurificationUsd: number;
  notes: string[];
}

export interface HalalTradeGateResult {
  allowed: boolean;
  status: ShariahStatus | "EXEMPT_SELL";
  reason: string;
  screen?: ShariahScreenResult;
}

export const SHARIAH_STANDARD_RULES: Record<
  ShariahStandard,
  {
    label: string;
    denominator: "marketCap" | "totalAssets";
    maxDebtPct: number;
    maxCashPct: number;
    maxReceivablesPct: number | null;
    maxImpureIncomePct: number;
    description: string;
  }
> = {
  AAOIFI: {
    label: "AAOIFI (Global Islamic Finance Standard)",
    denominator: "marketCap",
    maxDebtPct: 30,
    maxCashPct: 30,
    maxReceivablesPct: null,
    maxImpureIncomePct: 5,
    description: "Interest-bearing debt < 30% & deposits < 30% of Market Cap; impure income < 5%.",
  },
  DJIM: {
    label: "Dow Jones Islamic Market (DJIM)",
    denominator: "marketCap",
    maxDebtPct: 33,
    maxCashPct: 33,
    maxReceivablesPct: 33,
    maxImpureIncomePct: 5,
    description: "Debt, cash+interest securities, and receivables each < 33% of Market Cap.",
  },
  MSCI: {
    label: "MSCI Islamic Index Series",
    denominator: "totalAssets",
    maxDebtPct: 33.33,
    maxCashPct: 33.33,
    maxReceivablesPct: 33.33,
    maxImpureIncomePct: 5,
    description: "Debt, cash+interest securities, and receivables each < 33.33% of Total Assets.",
  },
  SP: {
    label: "S&P Shariah Indices",
    denominator: "marketCap",
    maxDebtPct: 33,
    maxCashPct: 33,
    maxReceivablesPct: 49,
    maxImpureIncomePct: 5,
    description: "Debt < 33%, cash < 33%, accounts receivable < 49% of Market Cap.",
  },
  FTSE: {
    label: "FTSE Shariah Global Equity",
    denominator: "totalAssets",
    maxDebtPct: 33,
    maxCashPct: 33,
    maxReceivablesPct: 50,
    maxImpureIncomePct: 5,
    description: "Debt < 33%, cash < 33%, receivables+cash < 50% of Total Assets.",
  },
};

export interface CertifiedHalalAsset {
  ticker: string;
  name: string;
  assetType: "ETF" | "Equity";
  sector: string;
  certifiedShariahEtf: boolean;
  price: number;
  dividendYield: number; // decimal
  histCagr: number; // decimal
  debtPct: number;
  cashPct: number;
  impurePct: number;
  rationale: string;
}

export const HALAL_DIVIDEND_GROWTH_UNIVERSE: CertifiedHalalAsset[] = [
  {
    ticker: "HLAL",
    name: "Wahed FTSE USA Shariah ETF",
    assetType: "ETF",
    sector: "Shariah US Large-Cap",
    certifiedShariahEtf: true,
    price: 56.4,
    dividendYield: 0.0115,
    histCagr: 0.148,
    debtPct: 14,
    cashPct: 12,
    impurePct: 0.4,
    rationale: "Core Wahed US Shariah-certified ETF tracking FTSE USA Shariah with dividend distributions.",
  },
  {
    ticker: "SPUS",
    name: "SP Funds S&P 500 Sharia Industry Exclusions ETF",
    assetType: "ETF",
    sector: "Shariah US Large-Cap",
    certifiedShariahEtf: true,
    price: 44.2,
    dividendYield: 0.0105,
    histCagr: 0.162,
    debtPct: 13,
    cashPct: 11,
    impurePct: 0.3,
    rationale: "Low-cost AAOIFI-screened S&P 500 Shariah core ETF with strong long-term compounding.",
  },
  {
    ticker: "UMMA",
    name: "Wahed Dow Jones Islamic World ETF",
    assetType: "ETF",
    sector: "Shariah Global Equity",
    certifiedShariahEtf: true,
    price: 27.8,
    dividendYield: 0.0165,
    histCagr: 0.095,
    debtPct: 16,
    cashPct: 14,
    impurePct: 0.5,
    rationale: "Wahed global ex-US Shariah diversification with steady international dividend yield.",
  },
  {
    ticker: "SPSK",
    name: "SP Funds Dow Jones Global Sukuk ETF",
    assetType: "ETF",
    sector: "Islamic Fixed Income (Sukuk)",
    certifiedShariahEtf: true,
    price: 18.1,
    dividendYield: 0.0445,
    histCagr: 0.032,
    debtPct: 0,
    cashPct: 5,
    impurePct: 0,
    rationale: "Shariah-compliant global Sukuk income ETF replacing conventional interest-bearing bonds.",
  },
  {
    ticker: "MSFT",
    name: "Microsoft Corporation",
    assetType: "Equity",
    sector: "Technology",
    certifiedShariahEtf: false,
    price: 432.5,
    dividendYield: 0.0076,
    histCagr: 0.215,
    debtPct: 3.1,
    cashPct: 2.5,
    impurePct: 0.8,
    rationale: "Fortress balance sheet (low debt), 20+ years of dividend growth, and enterprise AI compounding.",
  },
  {
    ticker: "AAPL",
    name: "Apple Inc.",
    assetType: "Equity",
    sector: "Technology",
    certifiedShariahEtf: false,
    price: 234.0,
    dividendYield: 0.0045,
    histCagr: 0.228,
    debtPct: 3.2,
    cashPct: 2.1,
    impurePct: 0.6,
    rationale: "Low debt-to-market-cap ratio, consistent dividend raises, and durable free cash flow.",
  },
  {
    ticker: "JNJ",
    name: "Johnson & Johnson",
    assetType: "Equity",
    sector: "Healthcare",
    certifiedShariahEtf: false,
    price: 158.2,
    dividendYield: 0.0315,
    histCagr: 0.068,
    debtPct: 9.8,
    cashPct: 6.4,
    impurePct: 0.7,
    rationale: "AAA-rated Dividend King (60+ yrs of increases) with conservative Shariah leverage ratios.",
  },
  {
    ticker: "PG",
    name: "Procter & Gamble Co.",
    assetType: "Equity",
    sector: "Consumer Staples",
    certifiedShariahEtf: false,
    price: 171.5,
    dividendYield: 0.0235,
    histCagr: 0.094,
    debtPct: 9.1,
    cashPct: 2.8,
    impurePct: 0.4,
    rationale: "Defensive consumer staples Dividend King with resilient cash flow and low debt ratio.",
  },
  {
    ticker: "AVGO",
    name: "Broadcom Inc.",
    assetType: "Equity",
    sector: "Semiconductors",
    certifiedShariahEtf: false,
    price: 184.0,
    dividendYield: 0.0128,
    histCagr: 0.345,
    debtPct: 8.6,
    cashPct: 1.5,
    impurePct: 0.5,
    rationale: "High dividend-growth semiconductor leader with strong AI infrastructure demand.",
  },
  {
    ticker: "XOM",
    name: "Exxon Mobil Corporation",
    assetType: "Equity",
    sector: "Energy",
    certifiedShariahEtf: false,
    price: 118.4,
    dividendYield: 0.0332,
    histCagr: 0.132,
    debtPct: 8.4,
    cashPct: 5.1,
    impurePct: 0.6,
    rationale: "High-yielding Energy Dividend Aristocrat with low leverage and strong free cash flow.",
  },
  {
    ticker: "ABBV",
    name: "AbbVie Inc.",
    assetType: "Equity",
    sector: "Healthcare",
    certifiedShariahEtf: false,
    price: 192.6,
    dividendYield: 0.0335,
    histCagr: 0.165,
    debtPct: 20.5,
    cashPct: 3.1,
    impurePct: 0.5,
    rationale: "High dividend yield (~3.3%) paired with solid immunology growth and passing AAOIFI ratios.",
  },
  {
    ticker: "HD",
    name: "The Home Depot, Inc.",
    assetType: "Equity",
    sector: "Consumer Discretionary",
    certifiedShariahEtf: false,
    price: 406.0,
    dividendYield: 0.0222,
    histCagr: 0.142,
    debtPct: 13.8,
    cashPct: 0.9,
    impurePct: 0.3,
    rationale: "Quality retail dividend grower with strong return on invested capital and clean Shariah screen.",
  },
];

const CERTIFIED_SHARIAH_ETFS = new Set(["HLAL", "SPUS", "UMMA", "SPSK", "SPRE", "ISUS", "IGDA"]);

const NON_COMPLIANT_CONVENTIONAL_ETFS = new Set([
  "BND",
  "AGG",
  "TLT",
  "IEF",
  "HYG",
  "LQD",
  "SHY",
  "SCHZ",
  "XLF",
  "KBE",
  "KRE",
  "JNK",
]);

const KNOWN_NON_COMPLIANT_TICKERS: Record<string, string[]> = {
  JPM: ["Conventional Banking & Interest Lending"],
  BAC: ["Conventional Banking & Interest Lending"],
  WFC: ["Conventional Banking & Interest Lending"],
  C: ["Conventional Banking & Interest Lending"],
  GS: ["Conventional Investment Banking & Interest"],
  MS: ["Conventional Investment Banking & Interest"],
  BLK: ["Conventional Asset Management & Financial Services"],
  V: ["Conventional Payment/Financial Services Review"],
  MA: ["Conventional Payment/Financial Services Review"],
  AXP: ["Interest-Bearing Credit Lending"],
  COF: ["Interest-Bearing Consumer Credit"],
  BRK: ["Conventional Insurance & Financial Holdings"],
  "BRK.B": ["Conventional Insurance & Financial Holdings"],
  "BRK-B": ["Conventional Insurance & Financial Holdings"],
  HOOD: ["Conventional Brokerage & Margin Lending"],
  SCHW: ["Conventional Brokerage & Banking"],
  MO: ["Tobacco"],
  PM: ["Tobacco"],
  BTI: ["Tobacco"],
  BUD: ["Alcohol"],
  DEO: ["Alcohol"],
  STZ: ["Alcohol"],
  LVS: ["Gambling / Casinos"],
  MGM: ["Gambling / Casinos"],
  WYNN: ["Gambling / Casinos"],
  DKNG: ["Sports Betting / Gambling"],
  LMT: ["Weapons & Defense Manufacturing"],
  RTX: ["Weapons & Defense Manufacturing"],
  NOC: ["Weapons & Defense Manufacturing"],
  GD: ["Weapons & Defense Manufacturing"],
  DIS: ["Adult / Non-Compliant Media Entertainment"],
  NFLX: ["Non-Compliant Media Entertainment"],
};

const HARAM_KEYWORDS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(bank|banking|mortgage|credit card|consumer lending|insurance|reinsurance)\b/i, label: "Conventional Financial Services / Interest" },
  { pattern: /\b(alcohol|brewery|distillery|wine|spirits|liquor)\b/i, label: "Alcohol" },
  { pattern: /\b(casino|gambling|wagering|sportsbook|lottery)\b/i, label: "Gambling" },
  { pattern: /\b(tobacco|cigarette|vaping|nicotine)\b/i, label: "Tobacco" },
  { pattern: /\b(pork|swine)\b/i, label: "Pork" },
  { pattern: /\b(adult entertainment|pornography)\b/i, label: "Adult Entertainment" },
  { pattern: /\b(weapons|munitions|missiles|defense contractor)\b/i, label: "Weapons & Defense" },
];

export function screenTickerShariah(
  rawTicker: string,
  standard: ShariahStandard = "AAOIFI",
  fundamentals?: ShariahFundamentals | null
): ShariahScreenResult {
  const ticker = rawTicker.trim().toUpperCase();
  const rules = SHARIAH_STANDARD_RULES[standard];
  const catalog = getCatalogAsset(ticker);
  const halalMatch = HALAL_DIVIDEND_GROWTH_UNIVERSE.find((h) => h.ticker === ticker);

  const name = fundamentals?.name || halalMatch?.name || catalog.name || ticker;
  const sector = fundamentals?.sector || halalMatch?.sector || catalog.sector || "Public Equity";
  const assetType = fundamentals?.assetType || halalMatch?.assetType || catalog.assetType || "Equity";
  const price =
    fundamentals?.price && fundamentals.price > 0
      ? fundamentals.price
      : halalMatch?.price ?? catalog.price;
  const dividendYieldPct = round2(
    ((fundamentals?.dividendYield ?? halalMatch?.dividendYield ?? catalog.dividendYield ?? 0) * 100)
  );
  const histCagrPct = round2(
    ((fundamentals?.histCagr ?? halalMatch?.histCagr ?? catalog.histCagr5y ?? 0.08) * 100)
  );
  const dataSource = fundamentals?.dataSource || (halalMatch ? "Certified Halal Baseline" : "Catalog Baseline");

  // 1. Certified Shariah ETF fast-path
  if (CERTIFIED_SHARIAH_ETFS.has(ticker)) {
    const debtVal = halalMatch?.debtPct ?? 12;
    const cashVal = halalMatch?.cashPct ?? 10;
    const impVal = halalMatch?.impurePct ?? 0.3;
    return {
      ticker,
      name,
      sector,
      assetType: "ETF",
      standard,
      status: "COMPLIANT",
      certifiedShariahEtf: true,
      businessPassed: true,
      businessFlags: [],
      ratios: [
        {
          id: "debt",
          label: `Debt / ${rules.denominator === "marketCap" ? "Market Cap" : "Total Assets"}`,
          valuePct: debtVal,
          thresholdPct: rules.maxDebtPct,
          passed: true,
          detail: "Certified Shariah ETF holdings screened by Shariah Supervisory Board.",
        },
        {
          id: "cash",
          label: `Cash & Interest Securities`,
          valuePct: cashVal,
          thresholdPct: rules.maxCashPct,
          passed: true,
          detail: "Maintains Shariah-compliant cash & deposit limits.",
        },
        {
          id: "impure",
          label: "Impure Income",
          valuePct: impVal,
          thresholdPct: rules.maxImpureIncomePct,
          passed: true,
          detail: "Purification ratio published annually by fund sponsor.",
        },
      ],
      purificationPct: impVal,
      price: round2(price),
      dividendYieldPct,
      histCagrPct,
      summary: `${ticker} is a certified Shariah-compliant ETF screened under ${standard} principles.`,
      dataSource,
    };
  }

  // 2. Conventional Bond / Financial ETF fast-fail
  if (NON_COMPLIANT_CONVENTIONAL_ETFS.has(ticker)) {
    return {
      ticker,
      name,
      sector,
      assetType: "ETF",
      standard,
      status: "NON_COMPLIANT",
      certifiedShariahEtf: false,
      businessPassed: false,
      businessFlags: ["Conventional Interest-Bearing Bonds or Financial Sector ETF"],
      ratios: [
        {
          id: "impure",
          label: "Interest-Bearing Exposure",
          valuePct: 100,
          thresholdPct: rules.maxImpureIncomePct,
          passed: false,
          detail: "Conventional fixed-income / banking ETFs earn interest (Riba). Consider Sukuk (SPSK).",
        },
      ],
      purificationPct: 0,
      price: round2(price),
      dividendYieldPct,
      histCagrPct,
      summary: `${ticker} holds conventional interest-bearing debt or financial institutions and fails ${standard}.`,
      dataSource,
    };
  }

  // 3. Broad Conventional Equity ETF (e.g., VTI, VOO, SPY, QQQ, SCHD) -> Non-Compliant due to embedded banks/haram constituents
  if (assetType === "ETF") {
    return {
      ticker,
      name,
      sector,
      assetType: "ETF",
      standard,
      status: "NON_COMPLIANT",
      certifiedShariahEtf: false,
      businessPassed: false,
      businessFlags: ["Unscreened Conventional Index ETF (contains banks, alcohol, defense, or high-debt companies)"],
      ratios: [
        {
          id: "business",
          label: "Index Constituent Screening",
          valuePct: null,
          thresholdPct: rules.maxImpureIncomePct,
          passed: false,
          detail: "Unscreened ETFs mix compliant and non-compliant holdings. Use HLAL, SPUS, or UMMA instead.",
        },
      ],
      purificationPct: 2.5,
      price: round2(price),
      dividendYieldPct,
      histCagrPct,
      summary: `${ticker} is an unscreened conventional ETF. Replace with certified Shariah ETFs like HLAL, SPUS, or UMMA.`,
      dataSource,
    };
  }

  // 4. Business Activity Screen for Individual Equities
  const businessFlags: string[] = [];
  if (KNOWN_NON_COMPLIANT_TICKERS[ticker]) {
    businessFlags.push(...KNOWN_NON_COMPLIANT_TICKERS[ticker]);
  }
  const textToScan = `${sector} ${fundamentals?.industry || ""} ${fundamentals?.businessSummary || ""}`;
  if (/financial\s*services|banks|insurance|credit\s*services/i.test(textToScan)) {
    if (!businessFlags.includes("Conventional Financial Services / Interest")) {
      businessFlags.push("Conventional Financial Services / Interest");
    }
  }
  for (const kw of HARAM_KEYWORDS) {
    if (kw.pattern.test(textToScan) && !businessFlags.includes(kw.label)) {
      businessFlags.push(kw.label);
    }
  }
  const businessPassed = businessFlags.length === 0;

  // 5. Financial Ratio Screen
  const denom =
    rules.denominator === "totalAssets"
      ? fundamentals?.totalAssets || fundamentals?.marketCap || null
      : fundamentals?.marketCap || fundamentals?.totalAssets || null;

  let debtPct: number | null =
    denom && fundamentals?.totalDebt !== null && fundamentals?.totalDebt !== undefined
      ? round2((fundamentals.totalDebt / denom) * 100)
      : halalMatch?.debtPct ?? null;

  let cashPct: number | null =
    denom && fundamentals?.totalCash !== null && fundamentals?.totalCash !== undefined
      ? round2((fundamentals.totalCash / denom) * 100)
      : halalMatch?.cashPct ?? null;

  let receivablesPct: number | null =
    denom && fundamentals?.receivables !== null && fundamentals?.receivables !== undefined
      ? round2((fundamentals.receivables / denom) * 100)
      : null;

  let impurePct: number | null = null;
  let impureNote = "Verify non-operating interest income in latest SEC 10-K / S-1 filing.";
  if (
    fundamentals?.totalRevenue &&
    fundamentals.totalRevenue > 0 &&
    fundamentals.interestIncomeEstimate !== null &&
    fundamentals.interestIncomeEstimate !== undefined
  ) {
    impurePct = round2(
      Math.min((fundamentals.interestIncomeEstimate / fundamentals.totalRevenue) * 100, 100)
    );
    impureNote = `${impurePct.toFixed(2)}% vs < ${rules.maxImpureIncomePct}% limit${
      fundamentals.secFilingForm ? ` (SEC ${fundamentals.secFilingForm})` : ""
    }`;
  } else if (
    fundamentals?.totalRevenue &&
    fundamentals.totalRevenue > 0 &&
    fundamentals?.totalCash &&
    fundamentals.totalCash > 0
  ) {
    // Safeguard for cash-rich / newly-IPO'd companies (e.g. ANT):
    // If ~4% Treasury yield on cash reserves would exceed 5% of total revenue, flag it!
    const imputedPct = round2(((fundamentals.totalCash * 0.04) / fundamentals.totalRevenue) * 100);
    if (imputedPct >= rules.maxImpureIncomePct) {
      impurePct = imputedPct;
      impureNote = `Est. ~${imputedPct.toFixed(1)}% imputed interest on cash reserves (>= ${rules.maxImpureIncomePct}%) — verify exact interest income in SEC 10-K/S-1.`;
    } else if (halalMatch) {
      impurePct = halalMatch.impurePct;
      impureNote = `${impurePct.toFixed(2)}% vs < ${rules.maxImpureIncomePct}% limit`;
    }
  } else if (halalMatch) {
    impurePct = halalMatch.impurePct;
    impureNote = `${impurePct.toFixed(2)}% vs < ${rules.maxImpureIncomePct}% limit`;
  } else if (!businessPassed) {
    impurePct = 15.0;
    impureNote = "Business activity screen failed.";
  }

  // If live Yahoo quoteSummary omitted debt/cash for a known non-haram ticker, keep ratios honest (null -> Questionable unless halalMatch)
  const ratios: ShariahRatioCheck[] = [
    {
      id: "debt",
      label: `Interest-Bearing Debt / ${rules.denominator === "marketCap" ? "Market Cap" : "Total Assets"}`,
      valuePct: debtPct,
      thresholdPct: rules.maxDebtPct,
      passed: debtPct !== null ? debtPct < rules.maxDebtPct : false,
      detail:
        debtPct !== null
          ? `${debtPct.toFixed(1)}% vs < ${rules.maxDebtPct}% limit`
          : "Balance sheet debt data unavailable — verify latest 10-K.",
    },
    {
      id: "cash",
      label: `Cash & Interest Securities / ${rules.denominator === "marketCap" ? "Market Cap" : "Total Assets"}`,
      valuePct: cashPct,
      thresholdPct: rules.maxCashPct,
      passed: cashPct !== null ? cashPct < rules.maxCashPct : false,
      detail:
        cashPct !== null
          ? `${cashPct.toFixed(1)}% vs < ${rules.maxCashPct}% limit`
          : "Cash & short-term investment data unavailable — verify latest 10-K.",
    },
    {
      id: "impure",
      label: "Impure / Interest Income Ratio",
      valuePct: impurePct,
      thresholdPct: rules.maxImpureIncomePct,
      passed: impurePct !== null ? impurePct < rules.maxImpureIncomePct : false,
      detail: impureNote,
    },
  ];

  if (rules.maxReceivablesPct !== null && receivablesPct !== null) {
    ratios.push({
      id: "receivables",
      label: `Accounts Receivable / ${rules.denominator === "marketCap" ? "Market Cap" : "Total Assets"}`,
      valuePct: receivablesPct,
      thresholdPct: rules.maxReceivablesPct,
      passed: receivablesPct < rules.maxReceivablesPct,
      detail: `${receivablesPct.toFixed(1)}% vs < ${rules.maxReceivablesPct}% limit`,
    });
  }

  let status: ShariahStatus;
  if (!businessPassed) {
    status = "NON_COMPLIANT";
  } else if (ratios.some((r) => r.valuePct !== null && !r.passed)) {
    status = "NON_COMPLIANT";
  } else if (ratios.some((r) => r.valuePct === null)) {
    status = "QUESTIONABLE";
  } else {
    status = "COMPLIANT";
  }

  const purificationPct =
    status === "COMPLIANT" && impurePct !== null ? round2(Math.min(Math.max(impurePct, 0), 5)) : 0;

  const summary =
    status === "COMPLIANT"
      ? `${ticker} passes ${standard} business and financial ratio screens.`
      : status === "QUESTIONABLE"
      ? `${ticker} passed business screening but lacks live balance-sheet ratios; review 10-K before buying.`
      : `${ticker} fails ${standard}: ${
          !businessPassed
            ? businessFlags.join("; ")
            : ratios
                .filter((r) => !r.passed)
                .map((r) => `${r.label} (${r.valuePct?.toFixed(1)}% >= ${r.thresholdPct}%)`)
                .join("; ")
        }.`;

  return {
    ticker,
    name,
    sector,
    assetType,
    standard,
    status,
    certifiedShariahEtf: false,
    businessPassed,
    businessFlags,
    ratios,
    purificationPct,
    price: round2(price),
    dividendYieldPct,
    histCagrPct,
    summary,
    dataSource,
    secEdgarUrl: fundamentals?.secEdgarUrl ?? null,
    secFilingForm: fundamentals?.secFilingForm ?? null,
    secFilingDate: fundamentals?.secFilingDate ?? null,
  };
}

export function recommendHalalDividendGrowth(
  excludeTickers: string[] = [],
  limit = 12
): HalalAlternative[] {
  const excluded = new Set(excludeTickers.map((t) => t.trim().toUpperCase()));
  const scored: HalalAlternative[] = HALAL_DIVIDEND_GROWTH_UNIVERSE.filter(
    (item) => !excluded.has(item.ticker)
  ).map((item) => {
    const divScore = Math.min(item.dividendYield * 100 * 14, 42);
    const growthScore = Math.min(Math.max(item.histCagr * 100, 0) * 1.6, 38);
    const etfBonus = item.certifiedShariahEtf ? 18 : 0;
    const balanceBonus = Math.max(0, 12 - item.debtPct * 0.4);
    const score = round2(Math.min(divScore + growthScore + etfBonus + balanceBonus, 99));
    return {
      ticker: item.ticker,
      name: item.name,
      assetType: item.assetType,
      sector: item.sector,
      certifiedShariahEtf: item.certifiedShariahEtf,
      dividendYieldPct: round2(item.dividendYield * 100),
      histCagrPct: round2(item.histCagr * 100),
      price: round2(item.price),
      score,
      rationale: item.rationale,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

export function buildHalalSwapAlternatives(
  ticker: string,
  assetClass: string,
  excludeTickers: string[] = []
): HalalAlternative[] {
  const all = recommendHalalDividendGrowth([...excludeTickers, ticker], 12);
  if (assetClass === "Fixed Income") {
    const spsk = all.filter((a) => a.ticker === "SPSK");
    const others = all.filter((a) => a.ticker !== "SPSK").slice(0, 2);
    return [...spsk, ...others];
  }
  if (assetClass === "International Equity") {
    const umma = all.filter((a) => a.ticker === "UMMA");
    const others = all.filter((a) => a.ticker !== "UMMA").slice(0, 2);
    return [...umma, ...others];
  }
  // Always surface top certified Shariah ETFs (HLAL / SPUS) + top Halal dividend equity
  const etfs = all.filter((a) => a.certifiedShariahEtf && a.ticker !== "SPSK").slice(0, 2);
  const divStock = all.find((a) => !a.certifiedShariahEtf && a.dividendYieldPct >= 2.0) ?? all.find((a) => !a.certifiedShariahEtf);
  return divStock ? [...etfs, divStock] : etfs;
}

export function auditPortfolioShariah(
  holdings: Holding[],
  standard: ShariahStandard = "AAOIFI",
  fundamentalsByTicker: Record<string, ShariahFundamentals> = {}
): PortfolioShariahAudit {
  let totalValue = 0;
  let compliantValue = 0;
  let nonCompliantValue = 0;
  let questionableValue = 0;
  let totalAnnualPurification = 0;

  const heldTickers = holdings.map((h) => h.ticker.toUpperCase());

  const audited: PortfolioShariahHolding[] = holdings.map((h) => {
    const t = h.ticker.trim().toUpperCase();
    const fund = fundamentalsByTicker[t] ?? null;
    const screen = screenTickerShariah(t, standard, fund);
    const price = h.currentPrice && h.currentPrice > 0 ? h.currentPrice : screen.price;
    const mv = round2(h.shares * price);
    totalValue += mv;

    if (screen.status === "COMPLIANT") compliantValue += mv;
    else if (screen.status === "NON_COMPLIANT") nonCompliantValue += mv;
    else questionableValue += mv;

    const annualDividendEst = round2(mv * (screen.dividendYieldPct / 100));
    const purifRatio = h.purificationRatio ?? screen.purificationPct / 100;
    const annualPurificationEst = round2(annualDividendEst * purifRatio);
    totalAnnualPurification += annualPurificationEst;

    const suggestedAction: "KEEP" | "REVIEW" | "SELL_AND_REPLACE" =
      screen.status === "COMPLIANT"
        ? "KEEP"
        : screen.status === "QUESTIONABLE"
        ? "REVIEW"
        : "SELL_AND_REPLACE";

    const alternatives =
      suggestedAction === "KEEP"
        ? []
        : buildHalalSwapAlternatives(t, h.assetClass, heldTickers);

    return {
      ticker: t,
      name: h.name || screen.name,
      shares: round4(h.shares),
      marketValue: mv,
      accountType: h.accountType,
      screen,
      annualDividendEst,
      annualPurificationEst,
      suggestedAction,
      alternatives,
    };
  });

  // Sort non-compliant first so action items are immediately visible
  const order = { SELL_AND_REPLACE: 0, REVIEW: 1, KEEP: 2 };
  audited.sort((a, b) => order[a.suggestedAction] - order[b.suggestedAction] || b.marketValue - a.marketValue);

  return {
    standard,
    totalValue: round2(totalValue),
    compliantValue: round2(compliantValue),
    nonCompliantValue: round2(nonCompliantValue),
    questionableValue: round2(questionableValue),
    compliantPct: totalValue > 0 ? round2((compliantValue / totalValue) * 100) : 100,
    totalAnnualPurification: round2(totalAnnualPurification),
    holdings: audited,
    topHalalDividendPicks: recommendHalalDividendGrowth([], 12),
  };
}

export function calculatePortfolioZakat(params: {
  holdings: Holding[];
  method: "long_term_investor" | "active_trader";
  longTermZakatableRatio?: number; // default 0.30
  goldPricePerOz?: number; // default 2650
  silverPricePerOz?: number; // default 31
  annualPurificationUsd?: number;
}): ZakatNisabResult {
  const goldOz = params.goldPricePerOz && params.goldPricePerOz > 0 ? params.goldPricePerOz : 2650;
  const silverOz = params.silverPricePerOz && params.silverPricePerOz > 0 ? params.silverPricePerOz : 31;
  // 1 troy oz = 31.1035g; Gold Nisab = 85g, Silver Nisab = 595g
  const goldNisabUsd = round2((85 / 31.1035) * goldOz);
  const silverNisabUsd = round2((595 / 31.1035) * silverOz);
  const ratio = Math.min(Math.max(params.longTermZakatableRatio ?? 0.3, 0.05), 1.0);

  let totalPortfolioValue = 0;
  let zakatableValue = 0;

  for (const h of params.holdings) {
    const meta = getCatalogAsset(h.ticker);
    const price = h.currentPrice && h.currentPrice > 0 ? h.currentPrice : meta.price;
    const mv = h.shares * price;
    totalPortfolioValue += mv;

    if (h.zakatCategory === "exempt") continue;
    if (params.method === "active_trader") {
      zakatableValue += mv;
    } else if (h.zakatCategory === "cash_equivalent" || h.zakatCategory === "gold_silver" || h.zakatCategory === "short_term_trade") {
      zakatableValue += mv;
    } else {
      zakatableValue += mv * (h.zakatRatio ?? ratio);
    }
  }

  const aboveGoldNisab = zakatableValue >= goldNisabUsd;
  const aboveSilverNisab = zakatableValue >= silverNisabUsd;
  const zakatDueUsd = aboveGoldNisab ? round2(zakatableValue * 0.025) : 0;

  return {
    method: params.method,
    goldPricePerOz: round2(goldOz),
    silverPricePerOz: round2(silverOz),
    goldNisabUsd,
    silverNisabUsd,
    totalPortfolioValue: round2(totalPortfolioValue),
    zakatableValue: round2(zakatableValue),
    aboveGoldNisab,
    aboveSilverNisab,
    zakatDueUsd,
    annualPurificationUsd: round2(params.annualPurificationUsd ?? 0),
    notes: [
      params.method === "active_trader"
        ? "Active Trader method applies 2.5% to 100% of market value for non-exempt holdings."
        : `Long-Term Investor method applies 2.5% to ${(ratio * 100).toFixed(0)}% zakatable current-asset proxy on long-term equities and 100% on cash/gold.`,
      "Zakat applies after holding zakatable wealth above Nisab for one full lunar year (Hawl). Confirm retirement account rules with a qualified scholar.",
    ],
  };
}

/**
 * Deterministic Halal Pre-Trade Gate.
 * - SELL orders are ALWAYS allowed (so investors can divest non-compliant positions).
 * - BUY orders are blocked for options, margin, or non-compliant tickers.
 */
export function checkHalalTradeGate(params: {
  ticker: string;
  side: "BUY" | "SELL";
  assetClass?: "equity" | "etf" | "option" | "crypto" | "margin";
  standard?: ShariahStandard;
  fundamentals?: ShariahFundamentals | null;
}): HalalTradeGateResult {
  if (params.side === "SELL") {
    return {
      allowed: true,
      status: "EXEMPT_SELL",
      reason: "SELL orders are always permitted by the Halal Pre-Trade Gate to allow divesting non-compliant holdings.",
    };
  }
  if (params.assetClass === "option" || params.assetClass === "margin") {
    return {
      allowed: false,
      status: "NON_COMPLIANT",
      reason: `Halal Pre-Trade Gate blocks ${params.assetClass.toUpperCase()} BUY orders (Gharar / Riba).`,
    };
  }
  const screen = screenTickerShariah(
    params.ticker,
    params.standard ?? "AAOIFI",
    params.fundamentals
  );
  if (screen.status !== "COMPLIANT") {
    return {
      allowed: false,
      status: screen.status,
      reason: `Halal Pre-Trade Gate blocked BUY for ${screen.ticker} (${screen.status}): ${screen.summary}`,
      screen,
    };
  }
  return {
    allowed: true,
    status: "COMPLIANT",
    reason: `${screen.ticker} passed ${screen.standard} Shariah pre-trade gate.`,
    screen,
  };
}
