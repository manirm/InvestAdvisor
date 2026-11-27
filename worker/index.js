/**
 * InvestAdvisor Cloudflare Worker — Live Yahoo Finance Edge API (/api/market/*)
 * Runs 24/7 on Cloudflare's edge network with zero origin server required.
 * Uses Yahoo Finance open v8 chart + v1 search + best-effort v10 quoteSummary endpoints
 * (same architecture as Family App Hub's HalalScreener).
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

export async function fetchYahooQuote(rawTicker, range = "5y") {
  let sym = String(rawTicker || "").trim().toUpperCase();
  if (!sym) throw new Error("Ticker is required");

  // 1. Fetch search metadata (name, sector, quoteType)
  let searchQuote = null;
  try {
    const sRes = await fetch(
      `https://query2.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(sym)}&quotesCount=5&newsCount=0`,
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
    }
  } catch {
    // Non-fatal
  }

  // 2. Fetch v8 chart (always open without crumb) for live price & 5Y daily history
  const validRange = ["1y", "2y", "5y", "10y"].includes(range) ? range : "5y";
  const interval = validRange === "10y" ? "1wk" : "1d";
  const periodsPerYear = interval === "1wk" ? 52 : 252;

  const chartRes = await fetch(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${interval}&range=${validRange}`,
    { headers: YAHOO_HEADERS }
  );
  if (!chartRes.ok) {
    throw new Error(`Yahoo Finance could not find ticker '${sym}'`);
  }
  const chartJson = await chartRes.json();
  const result0 = chartJson?.chart?.result?.[0];
  const meta = result0?.meta;
  if (!meta) {
    throw new Error(`No chart data returned for '${sym}'`);
  }

  const closes =
    result0?.indicators?.adjclose?.[0]?.adjclose ||
    result0?.indicators?.quote?.[0]?.close ||
    [];
  const stats = computeStatsFromCloses(closes, periodsPerYear);

  const price = Number(meta.regularMarketPrice || meta.previousClose || 0);
  const name =
    searchQuote?.longname || searchQuote?.shortname || meta.longName || meta.shortName || sym;
  const sector =
    searchQuote?.sectorDisp ||
    searchQuote?.sector ||
    (searchQuote?.quoteType === "ETF" ? "Exchange Traded Fund" : "Public Equity");

  // 3. Best-effort v10 quoteSummary for P/E, dividend yield, beta, expense ratio
  let peRatio = null;
  let dividendYield = null;
  let beta = null;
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
      if (typeof sd.dividendYield?.raw === "number") dividendYield = sd.dividendYield.raw;
      else if (typeof sd.trailingAnnualDividendYield?.raw === "number")
        dividendYield = sd.trailingAnnualDividendYield.raw;
      if (typeof sd.beta?.raw === "number") beta = sd.beta.raw;
      else if (typeof ks.beta?.raw === "number") beta = ks.beta.raw;
      if (typeof fp.feesExpensesInvestment?.annualReportExpenseRatio?.raw === "number") {
        expenseRatio = fp.feesExpensesInvestment.annualReportExpenseRatio.raw;
      }
    }
  } catch {
    // Graceful fallback to chart + catalog defaults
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
    dataSource: "Yahoo Finance Live (Cloudflare Edge)",
    fetchedAt: new Date().toISOString(),
  };
}

export async function fetchYahooMonthlyHistory(tickers, years = 5) {
  const unique = Array.from(
    new Set(tickers.map((t) => String(t).trim().toUpperCase()).filter(Boolean))
  ).slice(0, 15);
  const range = years <= 1 ? "1y" : years <= 2 ? "2y" : years <= 5 ? "5y" : years <= 10 ? "10y" : "max";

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

export async function handleMarketApiRequest(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return jsonResponse({ ok: true });
  }

  if (url.pathname === "/api/market/health") {
    return jsonResponse({ status: "ok", source: "yahoo-finance-edge" }, 200, 60);
  }

  if (url.pathname === "/api/market/quote") {
    const ticker = url.searchParams.get("ticker") || "";
    const range = url.searchParams.get("range") || "5y";
    try {
      const data = await fetchYahooQuote(ticker, range);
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
    const settled = await Promise.allSettled(list.map((t) => fetchYahooQuote(t, "5y")));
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
