export type AssetClass =
  | "US Equity"
  | "International Equity"
  | "Fixed Income"
  | "Real Estate"
  | "Commodities"
  | "Cash";

export type AccountType = "Taxable" | "Tax-Deferred" | "Roth";

export type ZakatCategory =
  | "cash_equivalent"
  | "short_term_trade"
  | "long_term_equity"
  | "gold_silver"
  | "exempt";

export interface Holding {
  id: string;
  ticker: string;
  name: string;
  assetClass: AssetClass;
  accountType: AccountType;
  shares: number;
  costBasisPerShare: number;
  currentPrice?: number;
  targetWeight: number; // percentage 0-100
  daysHeld: number;
  zakatCategory: ZakatCategory;
  zakatRatio?: number; // e.g., 0.30 for long_term_equity
  purificationRatio?: number; // optional dividend purification decimal
}

export interface PortfolioConfig {
  name: string;
  holdings: Holding[];
  cashContribution: number;
  riskFreeRate: number; // annual decimal, e.g., 0.042
  driftThresholdPct: number; // percentage, e.g., 2.0
}

export interface HoldingAnalysis {
  id: string;
  ticker: string;
  name: string;
  assetClass: AssetClass;
  accountType: AccountType;
  shares: number;
  price: number;
  marketValue: number;
  costBasisTotal: number;
  unrealizedGainLoss: number;
  unrealizedGainLossPct: number;
  actualWeight: number; // percentage 0-100
  targetWeight: number; // percentage 0-100
  driftPct: number;
  zakatCategory: ZakatCategory;
  zakatableValue: number;
}

export interface RebalanceTrade {
  ticker: string;
  action: "BUY" | "SELL" | "HOLD";
  dollarAmount: number;
  estimatedShares: number;
  currentWeight: number;
  targetWeight: number;
  driftPct: number;
  reason: string;
}

export interface PortfolioMetrics {
  totalValue: number;
  totalCostBasis: number;
  totalUnrealizedGain: number;
  totalUnrealizedGainPct: number;
  expectedAnnualReturn: number; // percentage, e.g., 8.4
  annualizedVolatility: number; // percentage, e.g., 14.2
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdown: number; // negative percentage, e.g., -22.5
  portfolioBeta: number;
  weightedDividendYield: number; // percentage, e.g., 1.85
  weightedExpenseRatio: number; // percentage, e.g., 0.05
  herfindahlIndex: number; // 0-1
}

export interface ZakatSummary {
  totalZakatableValue: number;
  estimatedZakatDue: number;
  byCategory: Record<ZakatCategory, number>;
}

export interface PortfolioAnalysis {
  name: string;
  metrics: PortfolioMetrics;
  holdings: HoldingAnalysis[];
  allocationByClass: Record<string, number>;
  allocationByAccount: Record<string, number>;
  balancesByAccount: Record<AccountType, number>;
  rebalanceTrades: RebalanceTrade[];
  zakatSummary: ZakatSummary;
  dataSource: string;
}

// --- Individual Stock Growth Forecast ---
export interface StockGrowthInput {
  ticker: string;
  horizonYears: number; // 1-15
  initialInvestment: number;
  bearGrowthRate?: number | null; // annual decimal
  baseGrowthRate?: number | null; // annual decimal
  bullGrowthRate?: number | null; // annual decimal
  discountRate: number; // annual decimal, e.g., 0.10
  terminalGrowthRate: number; // annual decimal, e.g., 0.03
  reinvestDividends: boolean;
  numSimulations: number;
  seed?: number;
  customPrice?: number | null;
  customPe?: number | null;
  customVolatility?: number | null;
  customHistCagr?: number | null;
  customDividendYield?: number | null;
  customBeta?: number | null;
  customName?: string | null;
  customSector?: string | null;
  dataSourceLabel?: string | null;
  riskFreeRate?: number; // decimal, e.g., 0.042 from live ^TNX
}

export interface StockScenarioOutcome {
  scenario: "Bear" | "Base" | "Bull";
  annualGrowthRatePct: number;
  exitPeMultiple: number;
  projectedPrice: number;
  totalReturnPct: number;
  impliedCagrPct: number;
  projectedInvestmentValue: number;
}

export interface StockYearProjection {
  year: number;
  bearPrice: number;
  basePrice: number;
  bullPrice: number;
  mcP10: number;
  mcP50: number;
  mcP90: number;
}

export interface DcfSensitivityCell {
  growthRatePct: number;
  discountRatePct: number;
  intrinsicValue: number;
}

export interface StockGrowthResult {
  ticker: string;
  name: string;
  sector: string;
  currentPrice: number;
  peRatio: number | null;
  estimatedEps: number;
  dividendYieldPct: number;
  beta: number;
  historicalCagrPct: number;
  annualizedVolatilityPct: number;
  dcfIntrinsicValue: number;
  marginOfSafetyPct: number;
  reverseDcfImpliedGrowthPct: number;
  capmDiscountRatePct: number;
  probPositiveReturnPct: number;
  probDoublePct: number;
  scenarios: StockScenarioOutcome[];
  trajectory: StockYearProjection[];
  sensitivityMatrix: DcfSensitivityCell[];
  dataSource: string;
}

// --- Monte Carlo & Retirement Drawdown ---
export interface MonteCarloInput {
  initialPortfolio: number;
  annualContribution: number;
  yearsToRetirement: number;
  retirementYears: number;
  annualWithdrawalTodayDollars: number;
  socialSecurityAnnual: number;
  expectedReturnPreRet: number; // annual decimal
  volatilityPreRet: number; // annual decimal
  expectedReturnInRet: number; // annual decimal
  volatilityInRet: number; // annual decimal
  inflationRate: number; // annual decimal
  numSimulations: number;
  seed?: number;
  distribution?: "normal" | "student_t";
}

export interface CrisisScenarioOutcome {
  id: string;
  name: string;
  period: string;
  description: string;
  portfolioDrawdownPct: number;
  dollarImpact: number;
  estimatedRecoveryMonths: number;
}

export interface OptimizedStrategy {
  id: "max_sharpe" | "min_vol" | "risk_parity";
  label: string;
  description: string;
  expectedReturnPct: number;
  volatilityPct: number;
  sharpeRatio: number;
  weights: Record<string, number>; // ticker -> percentage (0-100)
}

export interface PortfolioOptimizationResult {
  tickers: string[];
  correlationMatrix: number[][]; // N x N in [-1, 1]
  strategies: OptimizedStrategy[];
  dataSource: string;
}

export interface MonteCarloYearPoint {
  year: number;
  phase: "Accumulation" | "Retirement";
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}

export interface MonteCarloResult {
  successRate: number; // percentage 0-100
  medianTerminalWealth: number;
  p10TerminalWealth: number;
  p90TerminalWealth: number;
  medianRetirementBalance: number;
  safeWithdrawalRateEstimate: number; // percentage
  depletionMedianYear: number | null;
  trajectory: MonteCarloYearPoint[];
}

// --- Screener ---
export interface ScreenerInput {
  assetType: "All" | "ETF" | "Equity";
  maxPe: number | null;
  minDividendYield: number | null; // percentage
  maxBeta: number | null;
  maxExpenseRatio: number | null; // percentage
  sortBy: "score" | "return1y" | "sharpe" | "dividendYield" | "peRatio" | "volatility";
  searchQuery?: string;
}

export interface ScreenerItem {
  ticker: string;
  name: string;
  assetType: "ETF" | "Equity";
  assetClass: AssetClass;
  sector: string;
  price: number;
  peRatio: number | null;
  dividendYield: number; // percentage
  expenseRatio: number | null; // percentage
  beta: number;
  return1y: number; // percentage
  volatility: number; // percentage
  sharpe: number;
  maxDrawdown: number; // negative percentage
  score: number;
}

// --- Backtesting ---
export interface BacktestAllocation {
  ticker: string;
  weight: number; // percentage
}

export interface BacktestInput {
  allocations: BacktestAllocation[];
  benchmark: "SPY" | "AGG" | "60/40";
  years: number;
  initialCapital: number;
  rebalanceFrequency: "none" | "monthly" | "quarterly" | "annual";
  seed?: number;
  liveHistory?: Record<string, Record<string, number>> | null;
}

export interface BacktestPoint {
  date: string;
  portfolioValue: number;
  benchmarkValue: number;
  portfolioDrawdown: number;
  benchmarkDrawdown: number;
}

export interface BacktestSummary {
  totalReturn: number; // percentage
  cagr: number; // percentage
  volatility: number; // percentage
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdown: number; // negative percentage
  finalValue: number;
}

export interface BacktestResult {
  portfolioSummary: BacktestSummary;
  benchmarkSummary: BacktestSummary;
  benchmarkTicker: string;
  series: BacktestPoint[];
  dataSource: string;
}

// --- Tax-Aware Modeling ---
export interface TaxHarvestInput {
  holdings: Holding[];
  marginalTaxRate: number; // decimal
  longTermCapGainsRate: number; // decimal
  minLossThreshold: number;
  halalOnly?: boolean;
}

export interface HarvestOpportunity {
  ticker: string;
  shares: number;
  costBasis: number;
  marketValue: number;
  unrealizedLoss: number;
  term: "Short-Term" | "Long-Term";
  estimatedTaxSavings: number;
  suggestedReplacement: string;
  replacementNote: string;
  washSaleWarning: string;
}

export interface TaxHarvestResult {
  totalHarvestableLoss: number;
  totalEstimatedTaxSavings: number;
  opportunities: HarvestOpportunity[];
}

export interface WithdrawalSequenceInput {
  taxableBalance: number;
  taxDeferredBalance: number;
  rothBalance: number;
  annualSpending: number;
  years: number;
  expectedReturn: number;
  inflationRate: number;
  ordinaryTaxRate: number;
  capGainsTaxRate: number;
  taxableGainRatio: number;
}

export interface StrategyTaxOutcome {
  strategyName: string;
  description: string;
  totalTaxesPaid: number;
  endingAfterTaxWealth: number;
  yearsFunded: number;
  effectiveTaxRate: number; // percentage
}

export interface WithdrawalSequenceResult {
  strategies: StrategyTaxOutcome[];
  recommendedStrategy: string;
  taxSavingsVsWorst: number;
}

// --- App State ---
export interface LocalPowerSettings {
  enableLocalApi: boolean;
  localApiUrl: string;
  enableLocalLlmServer: boolean;
  localLlmUrl: string;
  localLlmModel: string;
}

export interface AppState {
  portfolio: PortfolioConfig;
  localPower: LocalPowerSettings;
  lastStockTicker: string;
}
