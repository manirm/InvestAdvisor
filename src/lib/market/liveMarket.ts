import type { RawNewsItem } from "@/lib/finance/sentiment";
import { MARKET_CATALOG } from "@/lib/data/marketCatalog";

export interface TickerSearchResult {
  ticker: string;
  name: string;
  exchange: string;
  type: "EQUITY" | "ETF" | string;
}

export interface StockTechnicals {
  sma50: number | null;
  sma200: number | null;
  rsi14: number | null;
  high52w: number | null;
  low52w: number | null;
  trendSignal: string;
  macd?: number | null;
  macdSignal?: number | null;
  macdHist?: number | null;
  macdTrend?: string;
  bbUpper?: number | null;
  bbMid?: number | null;
  bbLower?: number | null;
  bbPercentB?: number | null;
  bbSignal?: string;
  volumeToday?: number | null;
  volume20dAvg?: number | null;
  volumeSpikeRatio?: number | null;
}

export interface MarketSentimentFactor {
  id: string;
  name: string;
  score: number;
  detail: string;
}

export interface MarketSentimentSnapshot {
  score: number; // 0-100
  label: "Extreme Fear" | "Fear" | "Neutral" | "Greed" | "Extreme Greed";
  factors: MarketSentimentFactor[];
  dataSource: string;
  fetchedAt: string;
}

export interface LiveQuote {
  ticker: string;
  name: string;
  sector: string;
  assetType: "ETF" | "Equity";
  price: number;
  peRatio: number | null;
  dividendYield: number | null; // annual decimal
  beta: number | null;
  expenseRatio: number | null; // annual decimal
  histCagr: number | null; // annual decimal
  volatility: number | null; // annual decimal
  maxDrawdown: number | null; // negative decimal
  return1y: number | null; // annual decimal
  technicals?: StockTechnicals | null;
  news?: RawNewsItem[];
  dataSource: string;
  fetchedAt: string;
}

export interface MacroIndexItem {
  symbol: string;
  label: string;
  unit: string;
  price: number;
  changePct: number;
}

export interface MacroSnapshot {
  indices: MacroIndexItem[];
  vixRegime: "Calm" | "Normal" | "Elevated" | "Stress";
  riskFreeRatePct: number;
  dataSource: string;
  fetchedAt: string;
}

export interface LiveHistoryResponse {
  years: number;
  seriesByTicker: Record<string, Record<string, number>>; // ticker -> { "YYYY-MM": close }
  dataSource: string;
  fetchedAt: string;
}

const QUOTE_CACHE = new Map<string, { ts: number; data: LiveQuote }>();
const HISTORY_CACHE = new Map<string, { ts: number; data: LiveHistoryResponse }>();
let MACRO_CACHE: { ts: number; data: MacroSnapshot } | null = null;
let SENTIMENT_CACHE: { ts: number; data: MarketSentimentSnapshot } | null = null;
const TTL_MS = 10 * 60 * 1000;

export async function fetchMarketSentiment({
  forceRefresh = false,
} = {}): Promise<MarketSentimentSnapshot | null> {
  if (!forceRefresh && SENTIMENT_CACHE && Date.now() - SENTIMENT_CACHE.ts < 5 * 60 * 1000) {
    return SENTIMENT_CACHE.data;
  }
  try {
    const res = await fetch("/api/market/sentiment");
    if (!res.ok) return null;
    const data = (await res.json()) as MarketSentimentSnapshot;
    if (data && typeof data.score === "number") {
      SENTIMENT_CACHE = { ts: Date.now(), data };
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchMacroSnapshot({
  forceRefresh = false,
} = {}): Promise<MacroSnapshot | null> {
  if (!forceRefresh && MACRO_CACHE && Date.now() - MACRO_CACHE.ts < 5 * 60 * 1000) {
    return MACRO_CACHE.data;
  }
  try {
    const res = await fetch("/api/market/macro");
    if (!res.ok) return null;
    const data = (await res.json()) as MacroSnapshot;
    if (data?.indices?.length) {
      MACRO_CACHE = { ts: Date.now(), data };
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchLiveQuote(
  ticker: string,
  { forceRefresh = false } = {}
): Promise<LiveQuote | null> {
  const sym = ticker.trim().toUpperCase();
  if (!sym) return null;

  if (!forceRefresh) {
    const cached = QUOTE_CACHE.get(sym);
    if (cached && Date.now() - cached.ts < TTL_MS) {
      return cached.data;
    }
  }

  try {
    const res = await fetch(`/api/market/quote?ticker=${encodeURIComponent(sym)}&range=5y`);
    if (!res.ok) return null;
    const data = (await res.json()) as LiveQuote;
    if (data && typeof data.price === "number" && data.price > 0) {
      QUOTE_CACHE.set(sym, { ts: Date.now(), data });
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchLiveQuotesBatch(
  tickers: string[],
  { forceRefresh = false } = {}
): Promise<Record<string, LiveQuote>> {
  const unique = Array.from(
    new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))
  );
  if (unique.length === 0) return {};

  const result: Record<string, LiveQuote> = {};
  const toFetch: string[] = [];

  for (const sym of unique) {
    const cached = QUOTE_CACHE.get(sym);
    if (!forceRefresh && cached && Date.now() - cached.ts < TTL_MS) {
      result[sym] = cached.data;
    } else {
      toFetch.push(sym);
    }
  }

  if (toFetch.length === 0) return result;

  try {
    const res = await fetch(
      `/api/market/quotes?tickers=${encodeURIComponent(toFetch.join(","))}`
    );
    if (!res.ok) return result;
    const json = (await res.json()) as { quotes?: Record<string, LiveQuote> };
    if (json?.quotes) {
      for (const [sym, q] of Object.entries(json.quotes)) {
        if (q && typeof q.price === "number" && q.price > 0) {
          QUOTE_CACHE.set(sym, { ts: Date.now(), data: q });
          result[sym] = q;
        }
      }
    }
  } catch {
    // Graceful offline fallback
  }
  return result;
}

export async function fetchLiveHistory(
  tickers: string[],
  years: number,
  { forceRefresh = false } = {}
): Promise<LiveHistoryResponse | null> {
  const unique = Array.from(
    new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))
  ).sort();
  if (unique.length === 0) return null;

  const key = `${unique.join(",")}:${years}`;
  if (!forceRefresh) {
    const cached = HISTORY_CACHE.get(key);
    if (cached && Date.now() - cached.ts < TTL_MS) {
      return cached.data;
    }
  }

  try {
    const res = await fetch(
      `/api/market/history?tickers=${encodeURIComponent(unique.join(","))}&years=${years}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as LiveHistoryResponse;
    if (data?.seriesByTicker && Object.keys(data.seriesByTicker).length > 0) {
      HISTORY_CACHE.set(key, { ts: Date.now(), data });
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function searchTickers(query: string): Promise<TickerSearchResult[]> {
  const q = query.trim();
  if (!q) return [];
  const qLower = q.toLowerCase();

  const results: TickerSearchResult[] = [];
  const seen = new Set<string>();

  // 1. Instant local catalog matches
  for (const item of Object.values(MARKET_CATALOG)) {
    if (
      item.ticker.toLowerCase().includes(qLower) ||
      item.name.toLowerCase().includes(qLower) ||
      item.sector.toLowerCase().includes(qLower)
    ) {
      results.push({
        ticker: item.ticker,
        name: item.name,
        exchange: "US",
        type: item.assetType === "ETF" ? "ETF" : "EQUITY",
      });
      seen.add(item.ticker);
    }
  }

  // 2. Live Yahoo Finance Edge company/ticker search
  try {
    const res = await fetch(`/api/market/search?q=${encodeURIComponent(q)}`);
    if (res.ok) {
      const json = (await res.json()) as { results?: TickerSearchResult[] };
      for (const item of json.results || []) {
        const sym = item.ticker.toUpperCase();
        if (sym && !seen.has(sym)) {
          results.push({ ...item, ticker: sym });
          seen.add(sym);
        }
      }
    }
  } catch {
    // Keep instant local matches offline
  }

  return results.slice(0, 8);
}

export interface StockIntelResponse {
  ticker: string;
  name: string;
  current_price: number | null;
  data_source: string;
  links: {
    stockanalysis_url: string;
    sec_8k_url: string;
    sec_10k_url: string;
    earnings_call_url: string;
  };
  earnings: {
    next_earnings_date: string | null;
    next_earnings_timestamp?: string | null;
    earnings_call_timestamp?: string | null;
    is_date_estimate?: boolean;
    days_until_earnings: number | null;
    next_eps_estimate?: number | null;
    next_revenue_estimate_b?: number | null;
    eps_history: Array<{
      quarter: string;
      eps_estimate: number | null;
      eps_actual: number | null;
      surprise_pct: number | null;
    }>;
  };
  options_sentiment: {
    available: boolean;
    expiration: string | null;
    call_volume: number;
    put_volume: number;
    call_open_interest: number;
    put_open_interest: number;
    put_call_volume_ratio: number | null;
    put_call_oi_ratio: number | null;
    avg_implied_vol_pct: number | null;
    max_pain_price: number | null;
    sentiment_label: string;
    halal_note: string;
  };
  analyst: {
    rating_key: string | null;
    analyst_count: number | null;
    target_low: number | null;
    target_mean: number | null;
    target_high: number | null;
    implied_upside_pct: number | null;
  };
  fundamentals: {
    forward_pe: number | null;
    peg_ratio: number | null;
    ev_to_ebitda: number | null;
    roe_pct: number | null;
    fcf_yield_pct: number | null;
    payout_ratio_pct: number | null;
    dividend_safety: string;
    short_pct_float: number | null;
    short_ratio_days: number | null;
  };
  technicals: {
    macd: number | null;
    macd_signal: number | null;
    macd_hist: number | null;
    macd_trend: string;
    bb_upper: number | null;
    bb_mid: number | null;
    bb_lower: number | null;
    bb_percent_b: number | null;
    bb_signal: string;
    volume_today: number | null;
    volume_20d_avg: number | null;
    volume_spike_ratio: number | null;
  };
  snowflake?: {
    value: number;
    future: number;
    past: number;
    health: number;
    dividend: number;
    total_score: number;
    color: "emerald" | "amber" | "rose";
    checks: Array<{
      pillar: "Value" | "Future" | "Past" | "Health" | "Dividend";
      label: string;
      passed: boolean;
      detail: string;
    }>;
  };
  rewards?: string[];
  risks?: string[];
  financial_health?: {
    total_cash_b: number | null;
    total_debt_b: number | null;
    net_cash_b: number | null;
    current_ratio: number | null;
    debt_to_equity_pct: number | null;
    profit_margin_pct: number | null;
    operating_margin_pct: number | null;
    revenue_growth_pct: number | null;
    earnings_growth_pct: number | null;
  };
  ownership?: {
    insiders_pct: number | null;
    institutions_pct: number | null;
    public_pct: number | null;
    top_holders: Array<{ name: string; pct_held: number | null }>;
  };
  insiders?: {
    net_sentiment: string;
    buys_count: number;
    sells_count: number;
    recent_transactions: Array<{
      insider: string;
      relation: string;
      action: "Buy" | "Sell" | "Other";
      shares: number;
      value_usd: number | null;
      date: string;
    }>;
    sec_form4_url: string;
  };
}

const STOCK_INTEL_CACHE = new Map<string, { ts: number; data: StockIntelResponse }>();

export async function fetchStockIntel(
  ticker: string,
  refresh = false
): Promise<StockIntelResponse | null> {
  const sym = ticker.trim().toUpperCase();
  if (!sym) return null;
  const cached = STOCK_INTEL_CACHE.get(sym);
  if (!refresh && cached && Date.now() - cached.ts < 10 * 60 * 1000) {
    return cached.data;
  }
  try {
    const res = await fetch(
      `/api/market/stock-intel?ticker=${encodeURIComponent(sym)}${refresh ? "&refresh=true" : ""}`
    );
    if (!res.ok) return null;
    const data = (await res.json()) as StockIntelResponse;
    if (data?.ticker) {
      STOCK_INTEL_CACHE.set(sym, { ts: Date.now(), data });
      return data;
    }
    return null;
  } catch {
    return null;
  }
}
