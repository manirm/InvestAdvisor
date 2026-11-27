/**
 * InvestAdvisor Cloudflare Worker — Live Yahoo Finance Edge API (/api/market/*)
 * Runs 24/7 on Cloudflare's edge network with zero origin server required.
 * Endpoints:
 *   GET /api/market/macro                  -> ^GSPC, ^IXIC, ^VIX, ^TNX, GC=F
 *   GET /api/market/quote?ticker=MSFT      -> Live price, 5Y CAGR, vol, beta vs ^GSPC, 12M div yield, SMA50/200, RSI14, 52W range
 *   GET /api/market/quotes?tickers=A,B     -> Batch live quotes
 *   GET /api/market/history?tickers=A,B&years=5 -> Live monthly adjusted close history
 */

const YAHOO_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
  Accept: "application/json",
};

function jsonResponse(data, status = 200, maxAgeSeconds = 900) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Cache-Control": status === 200 ? `public, max-age=${maxAgeSeconds}` : "no-store",
    },
  });
}

function computeTechnicals(closes) {
  const valid = closes.filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
  if (valid.length < 15) {
    return { sma50: null, sma200: null, rsi14: null, high52w: null, low52w: null, trendSignal: "Neutral" };
  }
  const avgLast = (n) => {
    if (valid.length < n) return null;
    const slice = valid.slice(-n);
    return Number((slice.reduce((s, v) => s + v, 0) / n).toFixed(2));
  };
  const sma50 = avgLast(50);
  const sma200 = avgLast(200);

  // 14-day Wilder/simple RSI
  const rsiSlice = valid.slice(-15);
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < rsiSlice.length; i++) {
    const diff = rsiSlice[i] - rsiSlice[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  const avgGain = gains / 14;
  const avgLoss = losses / 14;
  const rsi14 =
    avgLoss === 0 ? 100 : Number((100 - 100 / (1 + avgGain / avgLoss)).toFixed(1));

  const yearSlice = valid.slice(-252);
  const high52w = Number(Math.max(...yearSlice).toFixed(2));
  const low52w = Number(Math.min(...yearSlice).toFixed(2));

  let trendSignal = "Neutral";
  if (sma50 !== null && sma200 !== null) {
    if (sma50 > sma200 * 1.01) trendSignal = "Bullish (Golden Cross)";
    else if (sma50 < sma200 * 0.99) trendSignal = "Bearish (Death Cross)";
  }

  return { sma50, sma200, rsi14, high52w, low52w, trendSignal };
}

function computeStatsFromCloses(closes, periodsPerYear) {
  const valid = closes.filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
  if (valid.length < 2) {
    return { histCagr: null, volatility: null, maxDrawdown: null, return1y: null };
  }
  const rets = [];
  let peak = valid[0];
  let maxDd = 0;
  for (let i = 1; i < valid.length; i++) {
    rets.push(valid[i] / valid[i - 1] - 1);
    if (valid[i] > peak) peak = valid[i];
    const dd = valid[i] / peak - 1;
    if (dd < maxDd) maxDd = dd;
  }
  const nYears = Math.max(rets.length / periodsPerYear, 0.25);
  const histCagr = Math.pow(valid[valid.length - 1] / valid[0], 1 / nYears) - 1;

  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const variance =
    rets.reduce((s, r) => s + Math.pow(r - mean, 2), 0) / Math.max(rets.length - 1, 1);
  const volatility = Math.sqrt(variance) * Math.sqrt(periodsPerYear);

  const lookback1y = Math.min(Math.round(periodsPerYear), valid.length - 1);
  const return1y = valid[valid.length - 1] / valid[valid.length - 1 - lookback1y] - 1;

  return { histCagr, volatility, maxDrawdown: maxDd, return1y };
}

function computeRealizedBeta(stockTimestamps, stockCloses, spxMap) {
  if (!spxMap || stockTimestamps.length < 40) return null;
  const pairs = [];
  for (let i = 0; i < stockTimestamps.length; i++) {
    const c = stockCloses[i];
    if (typeof c !== "number" || !Number.isFinite(c) || c <= 0) continue;
    const dayKey = Math.floor(stockTimestamps[i] / 86400);
    const spxC = spxMap.get(dayKey);
    if (spxC && spxC > 0) pairs.push([c, spxC]);
  }
  if (pairs.length < 30) return null;

  const rS = [];
  const rM = [];
  for (let i = 1; i < pairs.length; i++) {
    rS.push(pairs[i][0] / pairs[i - 1][0] - 1);
    rM.push(pairs[i][1] / pairs[i - 1][1] - 1);
  }
  const meanS = rS.reduce((a, b) => a + b, 0) / rS.length;
  const meanM = rM.reduce((a, b) => a + b, 0) / rM.length;
  let cov = 0;
  let varM = 0;
  for (let i = 0; i < rS.length; i++) {
    const dm = rM[i] - meanM;
    cov += (rS[i] - meanS) * dm;
    varM += dm * dm;
  }
  if (varM <= 1e-12) return null;
  const beta = cov / varM;
  return Number(Math.min(Math.max(beta, -1.5), 3.5).toFixed(2));
}

async function fetchSpxDailyMap() {
  try {
    const res = await fetch(
      "https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=1d&range=2y",
      { headers: YAHOO_HEADERS }
    );
    if (!res.ok) return null;
    const json = await res.json();
    const r0 = json?.chart?.result?.[0];
    const ts = r0?.timestamp || [];
    const closes = r0?.indicators?.quote?.[0]?.close || [];
    const map = new Map();
    for (let i = 0; i < ts.length; i++) {
      if (typeof closes[i] === "number" && closes[i] > 0) {
        map.set(Math.floor(ts[i] / 86400), closes[i]);
      }
    }
    return map;
  } catch {
    return null;
  }
}

export async function fetchMacroIndices() {
  const defs = [
    { symbol: "^GSPC", label: "S&P 500", unit: "pts" },
    { symbol: "^IXIC", label: "Nasdaq", unit: "pts" },
    { symbol: "^VIX", label: "VIX", unit: "idx" },
    { symbol: "^TNX", label: "10Y Treasury", unit: "%" },
    { symbol: "GC=F", label: "Gold", unit: "$/oz" },
  ];

  const items = await Promise.all(
    defs.map(async (d) => {
      try {
        const res = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(d.symbol)}?interval=1d&range=5d`,
          { headers: YAHOO_HEADERS }
        );
        if (!res.ok) return null;
        const json = await res.json();
        const r0 = json?.chart?.result?.[0];
        const meta = r0?.meta;
        const closes = (r0?.indicators?.quote?.[0]?.close || []).filter(
          (v) => typeof v === "number" && Number.isFinite(v) && v > 0
        );
        const price = Number(meta?.regularMarketPrice || closes[closes.length - 1] || 0);
        const prev =
          closes.length >= 2
            ? closes[closes.length - 2]
            : Number(meta?.chartPreviousClose || price);
        const changePct = prev > 0 ? ((price - prev) / prev) * 100 : 0;
        return {
          symbol: d.symbol,
          label: d.label,
          unit: d.unit,
          price: Number(price.toFixed(2)),
          changePct: Number(changePct.toFixed(2)),
        };
      } catch {
        return null;
      }
    })
  );

  const valid = items.filter(Boolean);
  const vix = valid.find((i) => i.symbol === "^VIX")?.price ?? 18;
  const tnx = valid.find((i) => i.symbol === "^TNX")?.price ?? 4.2;
  const regime =
    vix < 15 ? "Calm" : vix < 22 ? "Normal" : vix < 30 ? "Elevated" : "Stress";

  return {
    indices: valid,
    vixRegime: regime,
    riskFreeRatePct: Number(tnx.toFixed(2)),
    dataSource: "Yahoo Finance Live (Cloudflare Edge)",
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchYahooQuote(rawTicker, range = "5y", { includeBeta = true } = {}) {
  let sym = String(rawTicker || "").trim().toUpperCase();
  if (!sym) throw new Error("Ticker is required");

  // 1. Search metadata + live news headlines (open without crumb!)
  let searchQuote = null;
  let news = [];
  try {
    const sRes = await fetch(
      `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=5&newsCount=8`,
      { headers: YAHOO_HEADERS }
    );
    if (sRes.ok) {
      const sData = await sRes.json();
      const quotes = sData.quotes || [];
      searchQuote =
        quotes.find((q) => (q.symbol || "").toUpperCase() === sym) ||
        quotes.find((q) => q.quoteType === "EQUITY" || q.quoteType === "ETF") ||
        quotes[0] ||
        null;
      if (searchQuote?.symbol) sym = String(searchQuote.symbol).toUpperCase();
      news = (sData.news || [])
        .filter((n) => n && n.title)
        .slice(0, 8)
        .map((n) => ({
          title: String(n.title),
          publisher: String(n.publisher || "Market News"),
          link: String(n.link || ""),
          publishedAt: n.providerPublishTime
            ? new Date(n.providerPublishTime * 1000).toISOString()
            : new Date().toISOString(),
        }));
    }
  } catch {
    // Non-fatal
  }

  // 2. Fetch v8 chart WITH events=div (open without crumb!) + optional ^GSPC map for realized beta
  const validRange = ["1y", "2y", "5y", "10y"].includes(range) ? range : "5y";
  const interval = validRange === "10y" ? "1wk" : "1d";
  const periodsPerYear = interval === "1wk" ? 52 : 252;

  const [chartRes, spxMap] = await Promise.all([
    fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&range=${validRange}&events=div`,
      { headers: YAHOO_HEADERS }
    ),
    includeBeta && sym !== "^GSPC" ? fetchSpxDailyMap() : Promise.resolve(null),
  ]);

  if (!chartRes.ok) {
    throw new Error(`Yahoo Finance could not find ticker '${sym}'`);
  }
  const chartJson = await chartRes.json();
  const result0 = chartJson?.chart?.result?.[0];
  const meta = result0?.meta;
  if (!meta) {
    throw new Error(`No chart data returned for '${sym}'`);
  }

  const timestamps = result0?.timestamp || [];
  const rawCloses = result0?.indicators?.quote?.[0]?.close || [];
  const adjCloses = result0?.indicators?.adjclose?.[0]?.adjclose || rawCloses;
  const stats = computeStatsFromCloses(adjCloses, periodsPerYear);
  const technicals = interval === "1d" ? computeTechnicals(rawCloses) : computeTechnicals([]);

  const price = Number(meta.regularMarketPrice || meta.previousClose || 0);
  const name =
    searchQuote?.longname || searchQuote?.shortname || meta.longName || meta.shortName || sym;
  const sector =
    searchQuote?.sectorDisp ||
    searchQuote?.sector ||
    (searchQuote?.quoteType === "ETF" ? "Exchange Traded Fund" : "Public Equity");

  // Compute live trailing 12-month dividend yield directly from v8 chart dividend events (crumb-free!)
  let dividendYield = null;
  const divEvents = result0?.events?.dividends;
  if (divEvents && price > 0) {
    const oneYearAgoSec = Math.floor(Date.now() / 1000) - 365 * 86400;
    let sum12m = 0;
    for (const ev of Object.values(divEvents)) {
      if (ev && typeof ev.amount === "number" && ev.date >= oneYearAgoSec) {
        sum12m += ev.amount;
      }
    }
    if (sum12m > 0) {
      dividendYield = Number((sum12m / price).toFixed(4));
    }
  }

  // Compute live realized beta directly against ^GSPC
  let beta = sym === "^GSPC" ? 1.0 : computeRealizedBeta(timestamps, rawCloses, spxMap);

  // 3. Best-effort v10 quoteSummary for P/E & expense ratio
  let peRatio = null;
  let expenseRatio = null;
  try {
    const qsRes = await fetch(
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=summaryDetail,defaultKeyStatistics,fundProfile`,
      { headers: YAHOO_HEADERS }
    );
    if (qsRes.ok) {
      const qsJson = await qsRes.json();
      const r0 = qsJson?.quoteSummary?.result?.[0] || {};
      const sd = r0.summaryDetail || {};
      const ks = r0.defaultKeyStatistics || {};
      const fp = r0.fundProfile || {};
      if (typeof sd.trailingPE?.raw === "number") peRatio = sd.trailingPE.raw;
      else if (typeof sd.forwardPE?.raw === "number") peRatio = sd.forwardPE.raw;
      if (dividendYield === null && typeof sd.dividendYield?.raw === "number") {
        dividendYield = sd.dividendYield.raw;
      }
      if (beta === null && typeof sd.beta?.raw === "number") beta = sd.beta.raw;
      else if (beta === null && typeof ks.beta?.raw === "number") beta = ks.beta.raw;
      if (typeof fp.feesExpensesInvestment?.annualReportExpenseRatio?.raw === "number") {
        expenseRatio = fp.feesExpensesInvestment.annualReportExpenseRatio.raw;
      }
    }
  } catch {
    // Graceful fallback
  }

  return {
    ticker: sym,
    name,
    sector,
    assetType: searchQuote?.quoteType === "ETF" ? "ETF" : "Equity",
    price: Number(price.toFixed(2)),
    peRatio: peRatio !== null ? Number(peRatio.toFixed(2)) : null,
    dividendYield: dividendYield !== null ? Number(dividendYield.toFixed(4)) : null,
    beta: beta !== null ? Number(beta.toFixed(2)) : null,
    expenseRatio: expenseRatio !== null ? Number(expenseRatio.toFixed(4)) : null,
    histCagr: stats.histCagr !== null ? Number(stats.histCagr.toFixed(4)) : null,
    volatility: stats.volatility !== null ? Number(stats.volatility.toFixed(4)) : null,
    maxDrawdown: stats.maxDrawdown !== null ? Number(stats.maxDrawdown.toFixed(4)) : null,
    return1y: stats.return1y !== null ? Number(stats.return1y.toFixed(4)) : null,
    technicals,
    news,
    dataSource: "Yahoo Finance Live (Cloudflare Edge)",
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchYahooMonthlyHistory(tickers, years = 5) {
  const unique = Array.from(
    new Set(tickers.map((t) => String(t).trim().toUpperCase()).filter(Boolean))
  ).slice(0, 15);
  const range =
    years <= 1 ? "1y" : years <= 2 ? "2y" : years <= 5 ? "5y" : years <= 10 ? "10y" : "max";

  const entries = await Promise.all(
    unique.map(async (sym) => {
      try {
        const res = await fetch(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1mo&range=${range}`,
          { headers: YAHOO_HEADERS }
        );
        if (!res.ok) return [sym, null];
        const json = await res.json();
        const r0 = json?.chart?.result?.[0];
        const timestamps = r0?.timestamp || [];
        const closes =
          r0?.indicators?.adjclose?.[0]?.adjclose ||
          r0?.indicators?.quote?.[0]?.close ||
          [];
        const points = {};
        for (let i = 0; i < timestamps.length; i++) {
          const c = closes[i];
          if (typeof c === "number" && Number.isFinite(c) && c > 0) {
            const d = new Date(timestamps[i] * 1000);
            const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
            points[key] = Number(c.toFixed(4));
          }
        }
        return [sym, points];
      } catch {
        return [sym, null];
      }
    })
  );

  const seriesByTicker = {};
  for (const [sym, pts] of entries) {
    if (pts && Object.keys(pts).length >= 6) {
      seriesByTicker[sym] = pts;
    }
  }

  return {
    years,
    seriesByTicker,
    dataSource: "Yahoo Finance Live Monthly History (Cloudflare Edge)",
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchDailyCloses(symbol, range = "6mo") {
  try {
    const res = await fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${range}`,
      { headers: YAHOO_HEADERS }
    );
    if (!res.ok) return [];
    const json = await res.json();
    const closes = json?.chart?.result?.[0]?.indicators?.quote?.[0]?.close || [];
    return closes.filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
  } catch {
    return [];
  }
}

function clampScore(v) {
  return Math.round(Math.min(Math.max(v, 0), 100));
}

export async function fetchMarketSentiment() {
  const [vix, gspc, hyg, ief, spy, tlt, qqq, xlp] = await Promise.all([
    fetchDailyCloses("^VIX", "6mo"),
    fetchDailyCloses("^GSPC", "1y"),
    fetchDailyCloses("HYG", "3mo"),
    fetchDailyCloses("IEF", "3mo"),
    fetchDailyCloses("SPY", "3mo"),
    fetchDailyCloses("TLT", "3mo"),
    fetchDailyCloses("QQQ", "3mo"),
    fetchDailyCloses("XLP", "3mo"),
  ]);

  const factors = [];

  // 1. Volatility (^VIX vs 50D SMA): lower VIX = Greed, higher VIX = Fear
  if (vix.length >= 20) {
    const lastVix = vix[vix.length - 1];
    const sma50 = vix.slice(-50).reduce((a, b) => a + b, 0) / Math.min(vix.length, 50);
    const ratio = (lastVix - sma50) / Math.max(sma50, 1);
    // Combine absolute VIX level + relative spike
    const absScore = 100 - ((lastVix - 12) / 24) * 100;
    const relScore = 50 - ratio * 140;
    const score = clampScore(0.6 * absScore + 0.4 * relScore);
    factors.push({
      id: "volatility",
      name: "Market Volatility (VIX)",
      score,
      detail: `VIX ${lastVix.toFixed(1)} vs 50D avg ${sma50.toFixed(1)}`,
    });
  }

  // 2. Momentum (^GSPC vs 125D SMA)
  if (gspc.length >= 50) {
    const last = gspc[gspc.length - 1];
    const sma125 = gspc.slice(-125).reduce((a, b) => a + b, 0) / Math.min(gspc.length, 125);
    const pctAbove = ((last - sma125) / sma125) * 100;
    const score = clampScore(50 + pctAbove * 4.5);
    factors.push({
      id: "momentum",
      name: "S&P 500 Momentum",
      score,
      detail: `${pctAbove >= 0 ? "+" : ""}${pctAbove.toFixed(1)}% vs 125D SMA`,
    });
  }

  // Helper for 20-day relative outperformance
  const relReturn20d = (a, b) => {
    const lb = Math.min(20, a.length - 1, b.length - 1);
    if (lb < 5) return null;
    const ra = a[a.length - 1] / a[a.length - 1 - lb] - 1;
    const rb = b[b.length - 1] / b[b.length - 1 - lb] - 1;
    return (ra - rb) * 100;
  };

  // 3. Junk Bond / Credit Appetite (HYG vs IEF)
  const creditSpread = relReturn20d(hyg, ief);
  if (creditSpread !== null) {
    const score = clampScore(50 + creditSpread * 12);
    factors.push({
      id: "credit",
      name: "Credit Risk Appetite (HYG/IEF)",
      score,
      detail: `20D spread ${creditSpread >= 0 ? "+" : ""}${creditSpread.toFixed(1)}%`,
    });
  }

  // 4. Safe-Haven Demand (SPY vs TLT)
  const safeHaven = relReturn20d(spy, tlt);
  if (safeHaven !== null) {
    const score = clampScore(50 + safeHaven * 6);
    factors.push({
      id: "safehaven",
      name: "Safe-Haven Rotation (SPY/TLT)",
      score,
      detail: `20D stocks vs bonds ${safeHaven >= 0 ? "+" : ""}${safeHaven.toFixed(1)}%`,
    });
  }

  // 5. Growth vs Defensive Leadership (QQQ vs XLP)
  const growthLead = relReturn20d(qqq, xlp);
  if (growthLead !== null) {
    const score = clampScore(50 + growthLead * 6);
    factors.push({
      id: "leadership",
      name: "Risk-On Leadership (QQQ/XLP)",
      score,
      detail: `20D tech vs staples ${growthLead >= 0 ? "+" : ""}${growthLead.toFixed(1)}%`,
    });
  }

  const composite =
    factors.length > 0
      ? Math.round(factors.reduce((s, f) => s + f.score, 0) / factors.length)
      : 50;

  const label =
    composite <= 25
      ? "Extreme Fear"
      : composite <= 44
      ? "Fear"
      : composite <= 55
      ? "Neutral"
      : composite <= 75
      ? "Greed"
      : "Extreme Greed";

  return {
    score: composite,
    label,
    factors,
    dataSource: "Yahoo Finance Live 5-Factor Gauge (Cloudflare Edge)",
    fetchedAt: new Date().toISOString(),
  };
}

export async function handleMarketApiRequest(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return jsonResponse({ ok: true });
  }

  if (url.pathname === "/api/market/health") {
    return jsonResponse({ status: "ok", source: "yahoo-finance-edge" }, 200, 60);
  }

  if (url.pathname === "/api/market/macro") {
    try {
      const data = await fetchMacroIndices();
      return jsonResponse(data, 200, 300);
    } catch (err) {
      return jsonResponse({ error: err?.message || "Failed to fetch macro indices" }, 502, 0);
    }
  }

  if (url.pathname === "/api/market/sentiment") {
    try {
      const data = await fetchMarketSentiment();
      return jsonResponse(data, 200, 300);
    } catch (err) {
      return jsonResponse({ error: err?.message || "Failed to compute market sentiment" }, 502, 0);
    }
  }

  if (url.pathname === "/api/market/search") {
    const q = (url.searchParams.get("q") || "").trim();
    if (!q) return jsonResponse({ query: "", results: [] }, 200, 60);
    try {
      const sRes = await fetch(
        `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=8&newsCount=0`,
        { headers: YAHOO_HEADERS }
      );
      if (!sRes.ok) return jsonResponse({ query: q, results: [] }, 200, 60);
      const sJson = await sRes.json();
      const results = [];
      const seen = new Set();
      for (const quote of sJson.quotes || []) {
        const sym = String(quote.symbol || "").toUpperCase();
        if (sym && !seen.has(sym) && (quote.quoteType === "EQUITY" || quote.quoteType === "ETF")) {
          results.push({
            ticker: sym,
            name: quote.longname || quote.shortname || sym,
            exchange: quote.exchDisp || "US",
            type: quote.quoteType,
          });
          seen.add(sym);
        }
      }
      return jsonResponse({ query: q, results: results.slice(0, 8) }, 200, 600);
    } catch {
      return jsonResponse({ query: q, results: [] }, 200, 60);
    }
  }

  if (url.pathname === "/api/market/quote") {
    const ticker = url.searchParams.get("ticker") || "";
    const range = url.searchParams.get("range") || "5y";
    try {
      const data = await fetchYahooQuote(ticker, range, { includeBeta: true });
      return jsonResponse(data, 200, 900);
    } catch (err) {
      return jsonResponse({ error: err?.message || "Failed to fetch quote" }, 404, 0);
    }
  }

  if (url.pathname === "/api/market/quotes") {
    const raw = url.searchParams.get("tickers") || "";
    const list = Array.from(
      new Set(raw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))
    ).slice(0, 20);
    if (list.length === 0) {
      return jsonResponse({ quotes: {}, dataSource: "Yahoo Finance Live (Cloudflare Edge)" });
    }
    const settled = await Promise.allSettled(
      list.map((t) => fetchYahooQuote(t, "5y", { includeBeta: false }))
    );
    const quotes = {};
    for (const r of settled) {
      if (r.status === "fulfilled" && r.value?.ticker) {
        quotes[r.value.ticker] = r.value;
      }
    }
    return jsonResponse(
      {
        quotes,
        dataSource: "Yahoo Finance Live (Cloudflare Edge)",
        fetchedAt: new Date().toISOString(),
      },
      200,
      900
    );
  }

  if (url.pathname === "/api/market/history") {
    const raw = url.searchParams.get("tickers") || "";
    const years = Math.min(Math.max(Number(url.searchParams.get("years")) || 5, 1), 20);
    const list = raw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (list.length === 0) {
      return jsonResponse({ error: "tickers parameter required" }, 400, 0);
    }
    try {
      const data = await fetchYahooMonthlyHistory(list, years);
      return jsonResponse(data, 200, 1800);
    } catch (err) {
      return jsonResponse({ error: err?.message || "Failed to fetch history" }, 502, 0);
    }
  }

  return jsonResponse({ error: "Not found" }, 404, 0);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/market/")) {
      return handleMarketApiRequest(request);
    }
    return env.ASSETS.fetch(request);
  },
};
