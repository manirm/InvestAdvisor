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
  "User-Agent": "Mozilla/5.0",
  Accept: "application/json",
};

// Cached Yahoo Finance session cookie + crumb for v7/options and v10/quoteSummary
let YAHOO_CRUMB_CACHE = { cookie: "", crumb: "", ts: 0 };

async function getYahooCrumbSession(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && YAHOO_CRUMB_CACHE.crumb && now - YAHOO_CRUMB_CACHE.ts < 25 * 60 * 1000) {
    return YAHOO_CRUMB_CACHE;
  }
  try {
    const fcRes = await fetch("https://fc.yahoo.com", {
      headers: {
        "User-Agent": YAHOO_HEADERS["User-Agent"],
        Accept: "text/html,application/xhtml+xml",
      },
      redirect: "manual",
    });
    const rawCookies =
      typeof fcRes.headers.getSetCookie === "function"
        ? fcRes.headers.getSetCookie()
        : (fcRes.headers.get("set-cookie") || "").split(/,(?=\s*[A-Za-z0-9_-]+=)/);
    const cookie = rawCookies
      .map((c) => c.split(";")[0].trim())
      .filter(Boolean)
      .join("; ");
    if (!cookie) return null;

    const crumbRes = await fetch("https://query2.finance.yahoo.com/v1/test/getcrumb", {
      headers: {
        "User-Agent": YAHOO_HEADERS["User-Agent"],
        Accept: "text/plain",
        Cookie: cookie,
      },
    });
    if (!crumbRes.ok) return null;
    const crumb = (await crumbRes.text()).trim();
    if (!crumb || crumb.startsWith("<")) return null;

    YAHOO_CRUMB_CACHE = { cookie, crumb, ts: now };
    return YAHOO_CRUMB_CACHE;
  } catch {
    return null;
  }
}

function computeOptionsMaxPain(calls, puts) {
  const strikes = Array.from(
    new Set(
      [...calls, ...puts]
        .map((c) => Number(c?.strike))
        .filter((s) => Number.isFinite(s) && s > 0)
    )
  ).sort((a, b) => a - b);
  if (strikes.length === 0) return null;

  let bestStrike = strikes[0];
  let minPayout = Infinity;
  for (const s of strikes) {
    let payout = 0;
    for (const c of calls) {
      const k = Number(c?.strike || 0);
      const oi = Number(c?.openInterest || 0);
      if (oi > 0 && s > k) payout += (s - k) * oi;
    }
    for (const p of puts) {
      const k = Number(p?.strike || 0);
      const oi = Number(p?.openInterest || 0);
      if (oi > 0 && k > s) payout += (k - s) * oi;
    }
    if (payout < minPayout) {
      minPayout = payout;
      bestStrike = s;
    }
  }
  return Number(bestStrike.toFixed(2));
}

function numOrNull(v, digits = 2) {
  const n = typeof v === "object" && v !== null ? v.raw : v;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  return Number(n.toFixed(digits));
}

function computeSnowflakeAndFlags({
  analyst,
  fundamentals,
  health,
  earningsHist,
  dividendYieldPct,
  insiders,
}) {
  const checks = [];
  const add = (pillar, label, passed, detail) =>
    checks.push({ pillar, label, passed: Boolean(passed), detail });

  const upside = analyst.implied_upside_pct;
  const rating = String(analyst.rating_key || "").toUpperCase();
  const fwdPe = fundamentals.forward_pe;
  const peg = fundamentals.peg_ratio;
  const evEbitda = fundamentals.ev_to_ebitda;
  const pb = fundamentals.price_to_book;
  const roe = fundamentals.roe_pct;
  const fcfY = fundamentals.fcf_yield_pct;
  const payout = fundamentals.payout_ratio_pct;
  const shortPct = fundamentals.short_pct_float;

  const cashB = health.total_cash_b;
  const debtB = health.total_debt_b;
  const currR = health.current_ratio;
  const dte = health.debt_to_equity_pct;
  const pm = health.profit_margin_pct;
  const om = health.operating_margin_pct;
  const revG = health.revenue_growth_pct;
  const earnG = health.earnings_growth_pct;

  // 1. VALUE (6)
  add("Value", "Below Fair Target (>10% upside)", upside !== null && upside > 10, upside !== null ? `${upside}%` : "N/A");
  add("Value", "Reasonable Forward P/E (<25x)", fwdPe !== null && fwdPe > 0 && fwdPe < 25, fwdPe !== null ? `${fwdPe}x` : "N/A");
  add("Value", "Attractive PEG Ratio (<2.0)", peg !== null && peg > 0 && peg < 2.0, peg !== null ? `${peg}` : "N/A");
  add("Value", "Reasonable EV/EBITDA (<18x)", evEbitda !== null && evEbitda > 0 && evEbitda < 18, evEbitda !== null ? `${evEbitda}x` : "N/A");
  add("Value", "Healthy FCF Yield (>2.5%)", fcfY !== null && fcfY > 2.5, fcfY !== null ? `${fcfY}%` : "N/A");
  add("Value", "Price/Book Below 8x", pb !== null && pb > 0 && pb < 8, pb !== null ? `${pb}x` : "N/A");

  // 2. FUTURE (6)
  const latestSurp = earningsHist.length ? earningsHist[earningsHist.length - 1].surprise_pct : null;
  add("Future", "Revenue Growth > 8%", revG !== null && revG > 8, revG !== null ? `${revG}%` : "N/A");
  add("Future", "Earnings Growth > 10%", earnG !== null && earnG > 10, earnG !== null ? `${earnG}%` : "N/A");
  add("Future", "Wall Street Buy Consensus", rating.includes("BUY"), rating || "N/A");
  add("Future", "Target Above Current Price", upside !== null && upside > 0, upside !== null ? `${upside}%` : "N/A");
  add("Future", "Profitable Forward Outlook", fwdPe !== null && fwdPe > 0, fwdPe !== null ? `Fwd P/E ${fwdPe}x` : "N/A");
  add("Future", "Beat Latest Quarter EPS", latestSurp !== null && latestSurp > 0, latestSurp !== null ? `${latestSurp}%` : "N/A");

  // 3. PAST (6)
  const beatsCount = earningsHist.filter((r) => (r.surprise_pct ?? -1) >= 0).length;
  add("Past", "Currently Profitable", pm !== null && pm > 0, pm !== null ? `${pm}% margin` : "N/A");
  add("Past", "High Net Margin (>10%)", pm !== null && pm > 10, pm !== null ? `${pm}%` : "N/A");
  add("Past", "Strong Operating Margin (>15%)", om !== null && om > 15, om !== null ? `${om}%` : "N/A");
  add("Past", "High Return on Equity (>15%)", roe !== null && roe > 15, roe !== null ? `${roe}%` : "N/A");
  add("Past", "Positive Free Cash Flow", fcfY !== null && fcfY > 0, fcfY !== null ? `${fcfY}% yield` : "N/A");
  add("Past", "Consistent EPS Beats (≥3/4 Qtrs)", earningsHist.length >= 3 && beatsCount >= 3, `${beatsCount}/${earningsHist.length} qtrs`);

  // 4. HEALTH (6)
  add("Health", "Short-Term Liquidity (Curr ≥1.2x)", currR !== null && currR >= 1.2, currR !== null ? `${currR}x` : "N/A");
  add("Health", "Manageable Debt/Equity (<80%)", dte !== null && dte < 80, dte !== null ? `${dte}%` : "N/A");
  add("Health", "Net Cash Balance Sheet", cashB !== null && debtB !== null && cashB >= debtB, cashB !== null && debtB !== null ? `$${cashB}B vs $${debtB}B` : "N/A");
  add("Health", "Cash Covers ≥50% of Debt", cashB !== null && debtB !== null && (debtB === 0 || cashB >= debtB * 0.5), cashB !== null ? `$${cashB}B cash` : "N/A");
  add("Health", "Low Short Interest (<5%)", shortPct !== null && shortPct < 5, shortPct !== null ? `${shortPct}%` : "N/A");
  add("Health", "Self-Funding (Positive FCF)", fcfY !== null && fcfY > 0, fcfY !== null ? `${fcfY}%` : "N/A");

  // 5. DIVIDEND (6)
  const dy = dividendYieldPct || 0;
  add("Dividend", "Pays a Dividend", dy > 0, dy > 0 ? `${dy.toFixed(2)}%` : "None");
  add("Dividend", "Meaningful Yield (≥1.5%)", dy >= 1.5, `${dy.toFixed(2)}%`);
  add("Dividend", "Income Tier Yield (≥2.5%)", dy >= 2.5, `${dy.toFixed(2)}%`);
  add("Dividend", "Sustainable Payout (≤65%)", dy > 0 && payout !== null && payout > 0 && payout <= 65, payout !== null ? `${payout}%` : "N/A");
  add("Dividend", "Very Safe Payout (≤45%)", dy > 0 && payout !== null && payout > 0 && payout <= 45, payout !== null ? `${payout}%` : "N/A");
  add("Dividend", "Dividend Backed by FCF", dy > 0 && fcfY !== null && fcfY > 0, fcfY !== null ? `FCF ${fcfY}%` : "N/A");

  const scoreFor = (p) => checks.filter((c) => c.pillar === p && c.passed).length;
  const value = scoreFor("Value");
  const future = scoreFor("Future");
  const past = scoreFor("Past");
  const healthScore = scoreFor("Health");
  const dividend = scoreFor("Dividend");
  const total_score = value + future + past + healthScore + dividend;
  const color = total_score >= 18 ? "emerald" : total_score >= 11 ? "amber" : "rose";

  const rewards = [];
  const risks = [];
  if (upside !== null && upside >= 15) {
    rewards.push(`Trading ${upside}% below Wall Street mean target ($${analyst.target_mean}).`);
  }
  if (roe !== null && roe >= 20) {
    rewards.push(`High Return on Equity (${roe}%), indicating efficient capital allocation.`);
  }
  if (revG !== null && revG >= 15) {
    rewards.push(`Strong top-line momentum with ${revG}% revenue growth.`);
  }
  if (cashB !== null && debtB !== null && cashB > debtB) {
    rewards.push(`Fortress net-cash balance sheet ($${cashB}B cash vs. $${debtB}B debt).`);
  }
  if (dy >= 1.5 && payout !== null && payout > 0 && payout <= 60) {
    rewards.push(`Well-covered ${dy.toFixed(2)}% dividend with a safe ${payout}% payout ratio.`);
  }
  if (insiders.net_sentiment === "Net Buying") {
    rewards.push(`Recent net insider buying (${insiders.buys_count} buys vs. ${insiders.sells_count} sells).`);
  }

  if (upside !== null && upside <= -10) {
    risks.push(`Trading ${Math.abs(upside)}% above Wall Street mean target — valuation may be stretched.`);
  }
  if (dte !== null && dte >= 120) {
    risks.push(`Elevated leverage with Debt-to-Equity of ${dte}%.`);
  }
  if (currR !== null && currR < 1.0) {
    risks.push(`Short-term liquidity tight (Current Ratio ${currR}x < 1.0x).`);
  }
  if (payout !== null && payout > 85) {
    risks.push(`High dividend payout ratio (${payout}%) — potential yield-trap risk.`);
  }
  if (shortPct !== null && shortPct >= 8) {
    risks.push(`Elevated short interest (${shortPct}% of float).`);
  }
  if (insiders.net_sentiment === "Net Selling" && insiders.sells_count >= 3) {
    risks.push(`Notable recent insider selling (${insiders.sells_count} sales vs. ${insiders.buys_count} buys).`);
  }
  if (pm !== null && pm < 0) {
    risks.push(`Currently unprofitable (${pm}% net profit margin).`);
  }

  return {
    snowflake: { value, future, past, health: healthScore, dividend, total_score, color, checks },
    rewards: rewards.slice(0, 5),
    risks: risks.slice(0, 5),
  };
}

export async function fetchStockIntel(rawTicker, forceRefresh = false) {
  const sym = String(rawTicker || "").trim().toUpperCase();
  if (!sym) throw new Error("Ticker is required");

  const session = await getYahooCrumbSession(forceRefresh);
  const authHeaders = session
    ? { ...YAHOO_HEADERS, Cookie: session.cookie }
    : { ...YAHOO_HEADERS };
  const crumbParam = session?.crumb ? `&crumb=${encodeURIComponent(session.crumb)}` : "";
  const crumbQuery = session?.crumb ? `?crumb=${encodeURIComponent(session.crumb)}` : "";

  const modules =
    "calendarEvents,earningsHistory,financialData,defaultKeyStatistics,summaryDetail,price,majorHoldersBreakdown,institutionOwnership,insiderTransactions";

  const [chartRes, qsRes, optRes] = await Promise.allSettled([
    fetch(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=6mo`,
      { headers: YAHOO_HEADERS }
    ),
    fetch(
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=${modules}${crumbParam}`,
      { headers: authHeaders }
    ),
    fetch(
      `https://query2.finance.yahoo.com/v7/finance/options/${encodeURIComponent(sym)}${crumbQuery}`,
      { headers: authHeaders }
    ),
  ]);

  let currentPrice = null;
  let companyName = sym;
  let rawCloses = [];
  let rawVolumes = [];
  let hasLiveChart = false;

  if (chartRes.status === "fulfilled" && chartRes.value.ok) {
    try {
      const cj = await chartRes.value.json();
      const r0 = cj?.chart?.result?.[0];
      if (r0?.meta) {
        hasLiveChart = true;
        currentPrice = numOrNull(r0.meta.regularMarketPrice ?? r0.meta.previousClose, 2);
        companyName = r0.meta.longName || r0.meta.shortName || sym;
        rawCloses = r0.indicators?.quote?.[0]?.close || [];
        rawVolumes = r0.indicators?.quote?.[0]?.volume || [];
      }
    } catch {
      // ignore
    }
  }

  const tech = computeTechnicals(rawCloses, rawVolumes);

  // Parse quoteSummary (Earnings, Analyst Targets, Fundamentals)
  let nextEarningsDate = null;
  let nextEarningsTimestamp = null;
  let earningsCallTimestamp = null;
  let isDateEstimate = true;
  let daysUntilEarnings = null;
  let nextEpsEstimate = null;
  let nextRevenueEstimateB = null;
  const epsHistory = [];
  let analyst = {
    rating_key: null,
    analyst_count: null,
    target_low: null,
    target_mean: null,
    target_high: null,
    implied_upside_pct: null,
  };
  let fundamentals = {
    forward_pe: null,
    peg_ratio: null,
    ev_to_ebitda: null,
    price_to_book: null,
    roe_pct: null,
    fcf_yield_pct: null,
    payout_ratio_pct: null,
    dividend_safety: "N/A",
    short_pct_float: null,
    short_ratio_days: null,
  };
  let financialHealth = {
    total_cash_b: null,
    total_debt_b: null,
    net_cash_b: null,
    current_ratio: null,
    debt_to_equity_pct: null,
    profit_margin_pct: null,
    operating_margin_pct: null,
    revenue_growth_pct: null,
    earnings_growth_pct: null,
  };
  let ownership = {
    insiders_pct: null,
    institutions_pct: null,
    public_pct: null,
    top_holders: [],
  };
  let insiders = {
    net_sentiment: "No Recent Data",
    buys_count: 0,
    sells_count: 0,
    recent_transactions: [],
    sec_form4_url: `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(sym)}&forms=4`,
  };
  let dividendYieldPct = null;
  let hasQuoteSummary = false;

  if (qsRes.status === "fulfilled" && qsRes.value.ok) {
    try {
      const qj = await qsRes.value.json();
      const res0 = qj?.quoteSummary?.result?.[0];
      if (res0) {
        hasQuoteSummary = true;
        const priceMod = res0.price || {};
        if (priceMod.longName || priceMod.shortName) {
          companyName = priceMod.longName || priceMod.shortName;
        }
        if (currentPrice === null) {
          currentPrice = numOrNull(priceMod.regularMarketPrice, 2);
        }

        // Earnings calendar & upcoming call date/time
        const calEarn = res0.calendarEvents?.earnings || {};
        const eDates = calEarn.earningsDate || [];
        if (eDates.length > 0 && eDates[0]?.raw) {
          const dt = new Date(eDates[0].raw * 1000);
          nextEarningsDate = dt.toISOString().slice(0, 10);
          nextEarningsTimestamp = dt.toISOString();
          daysUntilEarnings = Math.round((dt.getTime() - Date.now()) / 86400000);
        }
        const callDates = calEarn.earningsCallDate || [];
        if (callDates.length > 0 && callDates[0]?.raw) {
          const callMs = callDates[0].raw * 1000;
          if (callMs >= Date.now() - 86400000) {
            earningsCallTimestamp = new Date(callMs).toISOString();
          }
        }
        if (typeof calEarn.isEarningsDateEstimate === "boolean") {
          isDateEstimate = calEarn.isEarningsDateEstimate;
        }
        nextEpsEstimate = numOrNull(calEarn.earningsAverage, 2);
        const revAvgRaw = calEarn.revenueAverage?.raw;
        if (typeof revAvgRaw === "number" && Number.isFinite(revAvgRaw) && revAvgRaw > 0) {
          nextRevenueEstimateB = Number((revAvgRaw / 1e9).toFixed(2));
        }

        // Last 4Q EPS Surprise history
        const histList = res0.earningsHistory?.history || [];
        for (const h of histList.slice(-4)) {
          const qLabel = h.quarter?.fmt || h.period || "";
          const est = numOrNull(h.epsEstimate, 2);
          const act = numOrNull(h.epsActual, 2);
          const surpRaw = h.surprisePercent?.raw;
          const surpPct =
            typeof surpRaw === "number" && Number.isFinite(surpRaw)
              ? Number((surpRaw * 100).toFixed(2))
              : null;
          if (qLabel && (est !== null || act !== null)) {
            epsHistory.push({
              quarter: qLabel,
              eps_estimate: est,
              eps_actual: act,
              surprise_pct: surpPct,
            });
          }
        }

        // Analyst Consensus & Price Targets
        const fd = res0.financialData || {};
        const targetMean = numOrNull(fd.targetMeanPrice, 2);
        const impliedUpside =
          targetMean !== null && currentPrice && currentPrice > 0
            ? Number((((targetMean - currentPrice) / currentPrice) * 100).toFixed(1))
            : null;
        analyst = {
          rating_key: fd.recommendationKey
            ? String(fd.recommendationKey).replace(/_/g, " ").toUpperCase()
            : null,
          analyst_count: numOrNull(fd.numberOfAnalystOpinions, 0),
          target_low: numOrNull(fd.targetLowPrice, 2),
          target_mean: targetMean,
          target_high: numOrNull(fd.targetHighPrice, 2),
          implied_upside_pct: impliedUpside,
        };

        // Fundamentals, Dividend Safety & Short Interest
        const sd = res0.summaryDetail || {};
        const ks = res0.defaultKeyStatistics || {};
        const mcap = priceMod.marketCap?.raw || sd.marketCap?.raw || null;
        const fcf = fd.freeCashflow?.raw || null;
        const fcfYield =
          fcf !== null && mcap && mcap > 0 ? Number(((fcf / mcap) * 100).toFixed(2)) : null;
        const payoutRaw = sd.payoutRatio?.raw;
        const payoutPct =
          typeof payoutRaw === "number" && Number.isFinite(payoutRaw)
            ? Number((payoutRaw * 100).toFixed(1))
            : null;
        let divSafety = "No Dividend";
        if (payoutPct !== null && payoutPct > 0) {
          if (payoutPct <= 50) divSafety = "Very Safe";
          else if (payoutPct <= 75) divSafety = "Safe";
          else if (payoutPct <= 95) divSafety = "Watch";
          else divSafety = "High Risk / Trap";
        }
        const roeRaw = fd.returnOnEquity?.raw;
        const shortFloatRaw = ks.shortPercentOfFloat?.raw;

        fundamentals = {
          forward_pe: numOrNull(sd.forwardPE ?? ks.forwardPE, 2),
          peg_ratio: numOrNull(ks.pegRatio, 2),
          ev_to_ebitda: numOrNull(ks.enterpriseToEbitda, 2),
          price_to_book: numOrNull(ks.priceToBook, 2),
          roe_pct:
            typeof roeRaw === "number" && Number.isFinite(roeRaw)
              ? Number((roeRaw * 100).toFixed(1))
              : null,
          fcf_yield_pct: fcfYield,
          payout_ratio_pct: payoutPct,
          dividend_safety: divSafety,
          short_pct_float:
            typeof shortFloatRaw === "number" && Number.isFinite(shortFloatRaw)
              ? Number((shortFloatRaw * 100).toFixed(2))
              : null,
          short_ratio_days: numOrNull(ks.shortRatio, 2),
        };

        const dyRaw = sd.dividendYield?.raw;
        if (typeof dyRaw === "number" && Number.isFinite(dyRaw)) {
          dividendYieldPct = dyRaw < 0.25 ? Number((dyRaw * 100).toFixed(2)) : Number(dyRaw.toFixed(2));
        }

        // Financial Health
        const cashRaw = fd.totalCash?.raw;
        const debtRaw = fd.totalDebt?.raw;
        const cashB = typeof cashRaw === "number" && Number.isFinite(cashRaw) ? Number((cashRaw / 1e9).toFixed(2)) : null;
        const debtB = typeof debtRaw === "number" && Number.isFinite(debtRaw) ? Number((debtRaw / 1e9).toFixed(2)) : null;
        const pmRaw = fd.profitMargins?.raw;
        const omRaw = fd.operatingMargins?.raw;
        const revGRaw = fd.revenueGrowth?.raw;
        const earnGRaw = fd.earningsGrowth?.raw;
        financialHealth = {
          total_cash_b: cashB,
          total_debt_b: debtB,
          net_cash_b: cashB !== null && debtB !== null ? Number((cashB - debtB).toFixed(2)) : null,
          current_ratio: numOrNull(fd.currentRatio, 2),
          debt_to_equity_pct: numOrNull(fd.debtToEquity, 1),
          profit_margin_pct: typeof pmRaw === "number" ? Number((pmRaw * 100).toFixed(1)) : null,
          operating_margin_pct: typeof omRaw === "number" ? Number((omRaw * 100).toFixed(1)) : null,
          revenue_growth_pct: typeof revGRaw === "number" ? Number((revGRaw * 100).toFixed(1)) : null,
          earnings_growth_pct: typeof earnGRaw === "number" ? Number((earnGRaw * 100).toFixed(1)) : null,
        };

        // Ownership Breakdown
        const mhb = res0.majorHoldersBreakdown || {};
        const insPctRaw = mhb.insidersPercentHeld?.raw ?? ks.heldPercentInsiders?.raw;
        const instPctRaw = mhb.institutionsPercentHeld?.raw ?? ks.heldPercentInstitutions?.raw;
        const insPct = typeof insPctRaw === "number" ? Number((insPctRaw * 100).toFixed(1)) : null;
        const instPct = typeof instPctRaw === "number" ? Number((instPctRaw * 100).toFixed(1)) : null;
        const pubPct =
          insPct !== null || instPct !== null
            ? Number(Math.max(0, 100 - (insPct || 0) - (instPct || 0)).toFixed(1))
            : null;
        const topHolders = (res0.institutionOwnership?.ownershipList || [])
          .slice(0, 5)
          .map((h) => ({
            name: String(h.organization || "").trim(),
            pct_held:
              typeof h.pctHeld?.raw === "number" ? Number((h.pctHeld.raw * 100).toFixed(2)) : null,
          }))
          .filter((h) => h.name);
        ownership = {
          insiders_pct: insPct,
          institutions_pct: instPct,
          public_pct: pubPct,
          top_holders: topHolders,
        };

        // Recent Insider Transactions
        const txList = res0.insiderTransactions?.transactions || [];
        let buysCount = 0;
        let sellsCount = 0;
        const recentTx = [];
        for (const tx of txList.slice(0, 12)) {
          const txt = String(tx.transactionText || "").toLowerCase();
          let action = "Other";
          if (txt.includes("purchase") || txt.includes("buy")) {
            action = "Buy";
            buysCount += 1;
          } else if (txt.includes("sale") || txt.includes("sell")) {
            action = "Sell";
            sellsCount += 1;
          }
          if (recentTx.length < 6) {
            recentTx.push({
              insider: String(tx.filerName || "Insider").slice(0, 32),
              relation: String(tx.filerRelation || "").slice(0, 24),
              action,
              shares: Number(tx.shares?.raw || 0),
              value_usd: typeof tx.value?.raw === "number" ? Math.round(tx.value.raw) : null,
              date: tx.startDate?.fmt || "",
            });
          }
        }
        let netSentiment = "No Recent Data";
        if (buysCount > 0 || sellsCount > 0) {
          netSentiment =
            buysCount > sellsCount
              ? "Net Buying"
              : sellsCount > buysCount
              ? "Net Selling"
              : "Balanced";
        }
        insiders = {
          net_sentiment: netSentiment,
          buys_count: buysCount,
          sells_count: sellsCount,
          recent_transactions: recentTx,
          sec_form4_url: `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(sym)}&forms=4`,
        };
      }
    } catch {
      // ignore
    }
  }

  // Parse Options Chain (Read-Only Market Sentiment Gauge)
  let optionsSentiment = {
    available: false,
    expiration: null,
    call_volume: 0,
    put_volume: 0,
    call_open_interest: 0,
    put_open_interest: 0,
    put_call_volume_ratio: null,
    put_call_oi_ratio: null,
    avg_implied_vol_pct: null,
    max_pain_price: null,
    sentiment_label: "Unavailable",
    halal_note:
      "Read-only market sentiment gauge (like VIX). Options trading remains blocked by the Halal Pre-Trade Gate.",
  };

  if (optRes.status === "fulfilled" && optRes.value.ok) {
    try {
      const oj = await optRes.value.json();
      const opt0 = oj?.optionChain?.result?.[0]?.options?.[0];
      const calls = opt0?.calls || [];
      const puts = opt0?.puts || [];
      if (calls.length > 0 || puts.length > 0) {
        const expEpoch = opt0.expirationDate;
        const expDate = expEpoch ? new Date(expEpoch * 1000).toISOString().slice(0, 10) : null;
        const callVol = calls.reduce((s, c) => s + (Number(c.volume) || 0), 0);
        const putVol = puts.reduce((s, p) => s + (Number(p.volume) || 0), 0);
        const callOi = calls.reduce((s, c) => s + (Number(c.openInterest) || 0), 0);
        const putOi = puts.reduce((s, p) => s + (Number(p.openInterest) || 0), 0);
        const pcVol = callVol > 0 ? Number((putVol / callVol).toFixed(2)) : null;
        const pcOi = callOi > 0 ? Number((putOi / callOi).toFixed(2)) : null;

        // ATM IV (contracts within ±10% of current price)
        const refPrice = currentPrice || 0;
        const atmIvs = [...calls, ...puts]
          .filter((c) => {
            const iv = Number(c.impliedVolatility);
            const k = Number(c.strike);
            if (!Number.isFinite(iv) || iv <= 0 || iv > 5) return false;
            if (refPrice > 0 && Number.isFinite(k)) {
              return Math.abs(k - refPrice) / refPrice <= 0.1;
            }
            return true;
          })
          .map((c) => Number(c.impliedVolatility) * 100);
        const avgIv =
          atmIvs.length > 0
            ? Number((atmIvs.reduce((s, v) => s + v, 0) / atmIvs.length).toFixed(1))
            : null;

        const maxPain = computeOptionsMaxPain(calls, puts);
        let sentimentLabel = "Neutral";
        const gauge = pcVol ?? pcOi;
        if (gauge !== null) {
          if (gauge <= 0.65) sentimentLabel = "Bullish (Heavy Calls)";
          else if (gauge <= 0.85) sentimentLabel = "Mildly Bullish";
          else if (gauge >= 1.25) sentimentLabel = "Bearish / Hedged (Heavy Puts)";
          else if (gauge >= 1.05) sentimentLabel = "Cautious";
        }

        optionsSentiment = {
          available: true,
          expiration: expDate,
          call_volume: callVol,
          put_volume: putVol,
          call_open_interest: callOi,
          put_open_interest: putOi,
          put_call_volume_ratio: pcVol,
          put_call_oi_ratio: pcOi,
          avg_implied_vol_pct: avgIv,
          max_pain_price: maxPain,
          sentiment_label: sentimentLabel,
          halal_note:
            "Read-only market sentiment gauge (like VIX). Options trading remains blocked by the Halal Pre-Trade Gate.",
        };
      }
    } catch {
      // ignore
    }
  }

  const { snowflake, rewards, risks } = computeSnowflakeAndFlags({
    analyst,
    fundamentals,
    health: financialHealth,
    earningsHist: epsHistory,
    dividendYieldPct,
    insiders,
  });

  return {
    ticker: sym,
    name: companyName,
    current_price: currentPrice,
    data_source:
      hasQuoteSummary || optionsSentiment.available
        ? "Yahoo Finance Edge (Crumb Live)"
        : hasLiveChart
        ? "Yahoo Chart Edge (Partial)"
        : "Offline Fallback",
    links: {
      stockanalysis_url: `https://stockanalysis.com/stocks/${encodeURIComponent(sym.toLowerCase())}/`,
      sec_8k_url: `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(sym)}&forms=8-K`,
      sec_10k_url: `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(sym)}&forms=10-K`,
      earnings_call_url: `https://www.google.com/search?q=${encodeURIComponent(`${sym} latest earnings call transcript`)}`,
    },
    earnings: {
      next_earnings_date: nextEarningsDate,
      next_earnings_timestamp: nextEarningsTimestamp,
      earnings_call_timestamp: earningsCallTimestamp,
      is_date_estimate: isDateEstimate,
      days_until_earnings: daysUntilEarnings,
      next_eps_estimate: nextEpsEstimate,
      next_revenue_estimate_b: nextRevenueEstimateB,
      eps_history: epsHistory,
    },
    options_sentiment: optionsSentiment,
    analyst,
    fundamentals,
    technicals: {
      macd: tech.macd,
      macd_signal: tech.macdSignal,
      macd_hist: tech.macdHist,
      macd_trend: tech.macdTrend,
      bb_upper: tech.bbUpper,
      bb_mid: tech.bbMid,
      bb_lower: tech.bbLower,
      bb_percent_b: tech.bbPercentB,
      bb_signal: tech.bbSignal,
      volume_today: tech.volumeToday,
      volume_20d_avg: tech.volume20dAvg,
      volume_spike_ratio: tech.volumeSpikeRatio,
    },
    snowflake,
    rewards,
    risks,
    financial_health: financialHealth,
    ownership,
    insiders,
  };
}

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

function computeEmaSeries(values, span) {
  if (!values.length) return [];
  const k = 2 / (span + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function computeTechnicals(closes, volumes = []) {
  const valid = closes.filter((v) => typeof v === "number" && Number.isFinite(v) && v > 0);
  if (valid.length < 15) {
    return {
      sma50: null,
      sma200: null,
      rsi14: null,
      high52w: null,
      low52w: null,
      trendSignal: "Neutral",
      macd: null,
      macdSignal: null,
      macdHist: null,
      macdTrend: "Neutral",
      bbUpper: null,
      bbMid: null,
      bbLower: null,
      bbPercentB: null,
      bbSignal: "Neutral",
      volumeToday: null,
      volume20dAvg: null,
      volumeSpikeRatio: null,
    };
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

  // MACD (12, 26, 9)
  let macd = null;
  let macdSignal = null;
  let macdHist = null;
  let macdTrend = "Neutral";
  if (valid.length >= 35) {
    const ema12 = computeEmaSeries(valid, 12);
    const ema26 = computeEmaSeries(valid, 26);
    const macdLine = ema12.map((v, i) => v - ema26[i]);
    const sigLine = computeEmaSeries(macdLine, 9);
    const lastMacd = macdLine[macdLine.length - 1];
    const lastSig = sigLine[sigLine.length - 1];
    const lastHist = lastMacd - lastSig;
    macd = Number(lastMacd.toFixed(3));
    macdSignal = Number(lastSig.toFixed(3));
    macdHist = Number(lastHist.toFixed(3));
    if (lastHist > 0 && lastMacd > 0) macdTrend = "Bullish Momentum";
    else if (lastHist > 0) macdTrend = "Bullish Crossover";
    else if (lastHist < 0 && lastMacd < 0) macdTrend = "Bearish Momentum";
    else if (lastHist < 0) macdTrend = "Bearish Crossover";
  }

  // Bollinger Bands (20D ± 2σ)
  let bbUpper = null;
  let bbMid = null;
  let bbLower = null;
  let bbPercentB = null;
  let bbSignal = "Neutral";
  if (valid.length >= 20) {
    const w = valid.slice(-20);
    const mean = w.reduce((s, v) => s + v, 0) / 20;
    const variance = w.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / 20;
    const std = Math.sqrt(variance);
    const upper = mean + 2 * std;
    const lower = mean - 2 * std;
    const lastClose = valid[valid.length - 1];
    bbUpper = Number(upper.toFixed(2));
    bbMid = Number(mean.toFixed(2));
    bbLower = Number(lower.toFixed(2));
    if (upper > lower) {
      const pctB = (lastClose - lower) / (upper - lower);
      bbPercentB = Number((pctB * 100).toFixed(1));
      if (pctB >= 0.95) bbSignal = "Upper Band (Stretched)";
      else if (pctB <= 0.05) bbSignal = "Lower Band (Oversold)";
      else if (pctB >= 0.7) bbSignal = "Upper Half";
      else if (pctB <= 0.3) bbSignal = "Lower Half";
      else bbSignal = "Mid-Band";
    }
  }

  // Volume Spike Ratio (today vs. 20D avg)
  let volumeToday = null;
  let volume20dAvg = null;
  let volumeSpikeRatio = null;
  const validVols = (Array.isArray(volumes) ? volumes : []).filter(
    (v) => typeof v === "number" && Number.isFinite(v) && v > 0
  );
  if (validVols.length >= 20) {
    const todayVol = validVols[validVols.length - 1];
    const avg20 = validVols.slice(-20).reduce((s, v) => s + v, 0) / 20;
    volumeToday = Math.round(todayVol);
    volume20dAvg = Math.round(avg20);
    volumeSpikeRatio = avg20 > 0 ? Number((todayVol / avg20).toFixed(2)) : null;
  }

  return {
    sma50,
    sma200,
    rsi14,
    high52w,
    low52w,
    trendSignal,
    macd,
    macdSignal,
    macdHist,
    macdTrend,
    bbUpper,
    bbMid,
    bbLower,
    bbPercentB,
    bbSignal,
    volumeToday,
    volume20dAvg,
    volumeSpikeRatio,
  };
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
  const rawVolumes = result0?.indicators?.quote?.[0]?.volume || [];
  const adjCloses = result0?.indicators?.adjclose?.[0]?.adjclose || rawCloses;
  const stats = computeStatsFromCloses(adjCloses, periodsPerYear);
  const technicals =
    interval === "1d" ? computeTechnicals(rawCloses, rawVolumes) : computeTechnicals([], []);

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

  if (url.pathname === "/api/market/stock-intel" || url.pathname.startsWith("/api/market/stock-intel/")) {
    const pathTicker = url.pathname.startsWith("/api/market/stock-intel/")
      ? decodeURIComponent(url.pathname.slice("/api/market/stock-intel/".length))
      : "";
    const ticker = (url.searchParams.get("ticker") || pathTicker || "").trim();
    const forceRefresh = url.searchParams.get("refresh") === "true";
    if (!ticker) {
      return jsonResponse({ error: "ticker parameter required" }, 400, 0);
    }
    try {
      const data = await fetchStockIntel(ticker, forceRefresh);
      return jsonResponse(data, 200, forceRefresh ? 0 : 600);
    } catch (err) {
      return jsonResponse({ error: err?.message || "Failed to fetch stock intelligence" }, 500, 0);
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

// ---------------------------------------------------------------------------
// Shariah Fundamentals Edge API (/api/shariah/*) + Official SEC EDGAR 10-K XBRL
// ---------------------------------------------------------------------------
const SEC_HEADERS = {
  "User-Agent": "InvestAdvisor/1.0 (educational-shariah-screener@local)",
  Accept: "application/json",
};

let cachedSecTickerMap = null;
let cachedSecTickerAt = 0;

async function lookupSecCik(ticker) {
  const sym = String(ticker || "").trim().toUpperCase();
  if (!sym) return null;
  const now = Date.now();
  if (!cachedSecTickerMap || now - cachedSecTickerAt > 12 * 3600 * 1000) {
    try {
      const res = await fetch("https://www.sec.gov/files/company_tickers.json", {
        headers: SEC_HEADERS,
      });
      if (res.ok) {
        const json = await res.json();
        const map = new Map();
        for (const row of Object.values(json)) {
          if (row?.ticker && row?.cik_str !== undefined) {
            map.set(String(row.ticker).toUpperCase(), String(row.cik_str).padStart(10, "0"));
          }
        }
        cachedSecTickerMap = map;
        cachedSecTickerAt = now;
      }
    } catch {
      return null;
    }
  }
  return cachedSecTickerMap?.get(sym) || null;
}

function latestXbrlUsdValue(usGaap, tagNames) {
  if (!usGaap) return null;
  for (const tag of tagNames) {
    const units = usGaap[tag]?.units?.USD;
    if (!Array.isArray(units) || units.length === 0) continue;
    // Prefer latest 10-K / 10-Q / S-1 / 20-F entry sorted by end date
    const valid = units
      .filter(
        (u) =>
          typeof u?.val === "number" &&
          Number.isFinite(u.val) &&
          (!u.form || /^(10-K|10-Q|S-1|20-F|40-F)/i.test(String(u.form)))
      )
      .sort((a, b) => String(b.end || "").localeCompare(String(a.end || "")));
    if (valid.length > 0) {
      return {
        val: valid[0].val,
        form: String(valid[0].form || "10-K"),
        filed: String(valid[0].filed || valid[0].end || ""),
      };
    }
  }
  return null;
}

async function fetchSecEdgarFacts(ticker) {
  const cik10 = await lookupSecCik(ticker);
  if (!cik10) return null;
  const secEdgarUrl = `https://www.sec.gov/edgar/browse/?CIK=${cik10}`;
  try {
    const res = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik10}.json`, {
      headers: SEC_HEADERS,
    });
    if (!res.ok) return { cik: cik10, secEdgarUrl };
    const json = await res.json();
    const usGaap = json?.facts?.["us-gaap"] || {};

    const interest = latestXbrlUsdValue(usGaap, [
      "InvestmentIncomeInterest",
      "InterestIncomeOperating",
      "InterestAndDividendIncomeOperating",
      "InterestIncomeOther",
      "InterestIncomeDomesticDeposits",
      "InterestAndOtherIncome",
    ]);
    const revenue = latestXbrlUsdValue(usGaap, [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
    ]);
    const debt = latestXbrlUsdValue(usGaap, [
      "LongTermDebt",
      "LongTermDebtNoncurrent",
      "DebtAndCapitalLeaseObligations",
    ]);
    const cash = latestXbrlUsdValue(usGaap, [
      "CashCashEquivalentsAndShortTermInvestments",
      "CashAndCashEquivalentsAtCarryingValue",
    ]);

    return {
      cik: cik10,
      secEdgarUrl,
      secInterestIncome: interest?.val ?? null,
      secRevenue: revenue?.val ?? null,
      secDebt: debt?.val ?? null,
      secCash: cash?.val ?? null,
      secFilingForm: interest?.form || revenue?.form || "10-K",
      secFilingDate: interest?.filed || revenue?.filed || "",
    };
  } catch {
    return { cik: cik10, secEdgarUrl };
  }
}

export async function fetchShariahFundamentals(rawTicker) {
  const sym = String(rawTicker || "").trim().toUpperCase();
  if (!sym) throw new Error("Ticker is required");

  // Run crumb-free quote, best-effort quoteSummary, and official SEC EDGAR 10-K XBRL in parallel
  const [quoteRes, qsRes, secRes] = await Promise.allSettled([
    fetchYahooQuote(sym, "5y", { includeBeta: false }),
    fetch(
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(
        sym
      )}?modules=assetProfile,summaryDetail,defaultKeyStatistics,financialData,balanceSheetHistory,incomeStatementHistory,price`,
      { headers: YAHOO_HEADERS }
    ),
    fetchSecEdgarFacts(sym),
  ]);

  const quote = quoteRes.status === "fulfilled" ? quoteRes.value : null;
  const sec = secRes.status === "fulfilled" ? secRes.value : null;
  let qs = null;
  if (qsRes.status === "fulfilled" && qsRes.value.ok) {
    try {
      const json = await qsRes.value.json();
      qs = json?.quoteSummary?.result?.[0] || null;
    } catch {
      qs = null;
    }
  }

  const profile = qs?.assetProfile || {};
  const sd = qs?.summaryDetail || {};
  const fd = qs?.financialData || {};
  const pr = qs?.price || {};
  const bs = qs?.balanceSheetHistory?.balanceSheetStatements?.[0] || {};
  const isStmt = qs?.incomeStatementHistory?.incomeStatementHistory?.[0] || {};

  const num = (v) => (typeof v?.raw === "number" && Number.isFinite(v.raw) ? v.raw : null);

  const marketCap = num(sd.marketCap) ?? num(pr.marketCap);
  const totalDebt = num(fd.totalDebt) ?? num(bs.longTermDebt) ?? sec?.secDebt ?? null;
  const totalCash =
    num(fd.totalCash) ??
    ((num(bs.cash) ?? 0) + (num(bs.shortTermInvestments) ?? 0) || null) ??
    sec?.secCash ??
    null;
  const totalAssets = num(bs.totalAssets);
  const receivables = num(bs.netReceivables);
  const totalRevenue = num(fd.totalRevenue) ?? num(isStmt.totalRevenue) ?? sec?.secRevenue ?? null;
  const interestExpense = num(isStmt.interestExpense);
  const otherIncome = num(isStmt.totalOtherIncomeExpenseNet);

  // Prefer official SEC EDGAR 10-K/10-Q/S-1 interest income over Yahoo's rough estimate
  const interestIncomeEstimate =
    sec?.secInterestIncome !== null && sec?.secInterestIncome !== undefined
      ? sec.secInterestIncome
      : otherIncome !== null && otherIncome > 0
      ? otherIncome
      : interestExpense !== null && interestExpense < 0
      ? Math.abs(interestExpense) * 0.25
      : null;

  return {
    ticker: quote?.ticker || sym,
    name: quote?.name || pr.longName || pr.shortName || sym,
    sector: profile.sector || quote?.sector || "Public Equity",
    industry: profile.industry || "",
    businessSummary: typeof profile.longBusinessSummary === "string"
      ? profile.longBusinessSummary.slice(0, 600)
      : "",
    assetType: quote?.assetType || (pr.quoteType === "ETF" ? "ETF" : "Equity"),
    price: quote?.price ?? num(pr.regularMarketPrice) ?? null,
    marketCap,
    totalDebt,
    totalCash,
    totalAssets,
    receivables,
    totalRevenue,
    interestIncomeEstimate,
    secEdgarUrl: sec?.secEdgarUrl ?? null,
    secFilingForm: sec?.secFilingForm ?? null,
    secFilingDate: sec?.secFilingDate ?? null,
    dividendYield: quote?.dividendYield ?? num(sd.dividendYield),
    peRatio: quote?.peRatio ?? num(sd.trailingPE),
    histCagr: quote?.histCagr ?? null,
    return1y: quote?.return1y ?? null,
    beta: quote?.beta ?? num(sd.beta),
    dataSource:
      sec?.secInterestIncome !== null && sec?.secInterestIncome !== undefined
        ? `SEC EDGAR (${sec.secFilingForm}) + Yahoo Finance Live`
        : qs
        ? "Yahoo Finance Live Fundamentals (Cloudflare Edge)"
        : quote
        ? "Yahoo Finance Live Quote + Baseline Ratios (Cloudflare Edge)"
        : "Offline Baseline",
    fetchedAt: new Date().toISOString(),
  };
}

export async function handleShariahApiRequest(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return jsonResponse({ ok: true });
  }
  if (url.pathname === "/api/shariah/fundamentals") {
    const ticker = url.searchParams.get("ticker") || "";
    try {
      const data = await fetchShariahFundamentals(ticker);
      return jsonResponse(data, 200, 3600);
    } catch (err) {
      return jsonResponse({ error: err?.message || "Failed to fetch fundamentals" }, 400, 0);
    }
  }
  if (url.pathname === "/api/shariah/batch") {
    const raw = url.searchParams.get("tickers") || "";
    const list = Array.from(
      new Set(raw.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean))
    ).slice(0, 25);
    const settled = await Promise.allSettled(list.map((t) => fetchShariahFundamentals(t)));
    const items = {};
    for (let i = 0; i < list.length; i++) {
      const r = settled[i];
      if (r.status === "fulfilled") {
        items[list[i]] = r.value;
      }
    }
    return jsonResponse({ items, count: Object.keys(items).length }, 200, 1800);
  }
  return jsonResponse({ error: "Not found" }, 404, 0);
}

// ---------------------------------------------------------------------------
// Stateless Robinhood Agentic MCP CORS Relay (/api/broker/robinhood/*)
// Zero server-side token storage. Strict allowlist of Robinhood hosts only.
// ---------------------------------------------------------------------------
const ROBINHOOD_MCP_URL = "https://agent.robinhood.com/mcp/trading";
const ALLOWED_ROBINHOOD_HOSTS = new Set(["agent.robinhood.com", "api.robinhood.com"]);

function isAllowedRobinhoodUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === "https:" && ALLOWED_ROBINHOOD_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

function brokerCorsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const reqOrigin = new URL(request.url).origin;
  const isAllowed =
    origin === reqOrigin ||
    origin === "http://localhost:3001" ||
    origin === "http://127.0.0.1:3001" ||
    /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.(workers|pages)\.dev$/i.test(origin);
  return {
    "Content-Type": "application/json",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    "Access-Control-Allow-Origin": isAllowed && origin ? origin : reqOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id",
    "Access-Control-Expose-Headers": "Mcp-Session-Id",
    Vary: "Origin",
  };
}

function brokerJson(request, data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...brokerCorsHeaders(request), ...extraHeaders },
  });
}

export async function handleRobinhoodRelayRequest(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: brokerCorsHeaders(request) });
  }

  // 1. OAuth 2.1 Protected Resource + RFC 8414 §3 Authorization Server Metadata Discovery
  if (url.pathname === "/api/broker/robinhood/oauth/discover" && request.method === "GET") {
    try {
      const prRes = await fetch(
        "https://agent.robinhood.com/.well-known/oauth-protected-resource/mcp/trading",
        { headers: { Accept: "application/json" } }
      );
      const prJson = prRes.ok ? await prRes.json() : {};
      const authServerBase =
        Array.isArray(prJson.authorization_servers) && prJson.authorization_servers[0]
          ? String(prJson.authorization_servers[0])
          : "https://agent.robinhood.com/mcp/trading";

      const asParsed = new URL(authServerBase);
      const asPath = asParsed.pathname.replace(/\/+$/, "");
      const asMetaUrl = `${asParsed.origin}/.well-known/oauth-authorization-server${asPath}`;
      if (!isAllowedRobinhoodUrl(asMetaUrl)) {
        return brokerJson(request, { error: "Disallowed authorization server host" }, 400);
      }

      const asRes = await fetch(asMetaUrl, { headers: { Accept: "application/json" } });
      if (!asRes.ok) {
        return brokerJson(
          request,
          { error: `Robinhood OAuth discovery failed (${asRes.status})` },
          502
        );
      }
      const asJson = await asRes.json();
      return brokerJson(request, {
        resource: prJson.resource || ROBINHOOD_MCP_URL,
        authorization_endpoint: asJson.authorization_endpoint,
        token_endpoint: asJson.token_endpoint,
        registration_endpoint: asJson.registration_endpoint,
        scopes_supported: asJson.scopes_supported || prJson.scopes_supported || [],
      });
    } catch (err) {
      return brokerJson(
        request,
        { error: err?.message || "Failed to discover Robinhood OAuth metadata" },
        502
      );
    }
  }

  // 2. RFC 7591 Dynamic Client Registration Proxy
  if (url.pathname === "/api/broker/robinhood/oauth/register" && request.method === "POST") {
    try {
      const body = await request.json();
      const target = String(body?.registration_endpoint || "");
      if (!isAllowedRobinhoodUrl(target)) {
        return brokerJson(request, { error: "Invalid Robinhood registration_endpoint" }, 400);
      }
      const payload = { ...body };
      delete payload.registration_endpoint;
      const upstream = await fetch(target, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: brokerCorsHeaders(request),
      });
    } catch (err) {
      return brokerJson(
        request,
        { error: err?.message || "Dynamic client registration failed" },
        502
      );
    }
  }

  // 3. OAuth 2.1 PKCE Token Exchange / Refresh Proxy
  if (url.pathname === "/api/broker/robinhood/oauth/token" && request.method === "POST") {
    try {
      const body = await request.json();
      const target = String(body?.token_endpoint || "");
      if (!isAllowedRobinhoodUrl(target)) {
        return brokerJson(request, { error: "Invalid Robinhood token_endpoint" }, 400);
      }
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(body)) {
        if (k === "token_endpoint" || v === undefined || v === null) continue;
        params.set(k, String(v));
      }
      const upstream = await fetch(target, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: params.toString(),
      });
      const text = await upstream.text();
      return new Response(text, {
        status: upstream.status,
        headers: brokerCorsHeaders(request),
      });
    } catch (err) {
      return brokerJson(request, { error: err?.message || "OAuth token exchange failed" }, 502);
    }
  }

  // 4. Stateless Streamable HTTP MCP JSON-RPC Relay
  if (url.pathname === "/api/broker/robinhood/mcp" && request.method === "POST") {
    const authHeader = request.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return brokerJson(request, { error: "Missing Bearer Authorization header" }, 401);
    }
    try {
      const bodyText = await request.text();
      const forwardHeaders = {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: authHeader,
      };
      const sessionId = request.headers.get("Mcp-Session-Id");
      if (sessionId) {
        forwardHeaders["Mcp-Session-Id"] = sessionId;
      }

      const upstream = await fetch(ROBINHOOD_MCP_URL, {
        method: "POST",
        headers: forwardHeaders,
        body: bodyText,
      });

      const upstreamSession = upstream.headers.get("Mcp-Session-Id") || "";
      const contentType = upstream.headers.get("Content-Type") || "";
      const rawText = await upstream.text();

      // Unwrap SSE stream response into JSON if Robinhood responds with text/event-stream
      let parsedPayload = null;
      if (contentType.includes("text/event-stream")) {
        const dataLines = rawText
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trim())
          .filter((l) => l && l !== "[DONE]");
        for (let i = dataLines.length - 1; i >= 0; i--) {
          try {
            parsedPayload = JSON.parse(dataLines[i]);
            break;
          } catch {
            // Try previous event
          }
        }
      } else if (rawText.trim()) {
        try {
          parsedPayload = JSON.parse(rawText);
        } catch {
          parsedPayload = { raw: rawText };
        }
      }

      const extra = upstreamSession ? { "Mcp-Session-Id": upstreamSession } : {};
      return brokerJson(
        request,
        parsedPayload ?? { ok: upstream.ok },
        upstream.status,
        extra
      );
    } catch (err) {
      return brokerJson(request, { error: err?.message || "MCP relay request failed" }, 502);
    }
  }

  return brokerJson(request, { error: "Not found" }, 404);
}

// ---------------------------------------------------------------------------
// Strict Streaming Hugging Face MLC-AI Proxy (/api/hf-proxy/mlc-ai/*)
// Fallback for mobile browsers/networks where direct huggingface.co CORS/307 fails.
// Strictly allowlisted to https://huggingface.co/mlc-ai/* read-only GET/HEAD only.
// ---------------------------------------------------------------------------
export async function handleHfProxyRequest(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Range",
      },
    });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: "Method not allowed" }, 405, 0);
  }
  const prefix = "/api/hf-proxy/mlc-ai/";
  if (!url.pathname.startsWith(prefix) || url.pathname.includes("..")) {
    return jsonResponse({ error: "Only mlc-ai WebLLM repositories are allowed" }, 403, 0);
  }
  const subPath = url.pathname.slice(prefix.length);
  const targetUrl = `https://huggingface.co/mlc-ai/${subPath}`;

  try {
    const forwardHeaders = new Headers();
    const range = request.headers.get("Range");
    if (range) forwardHeaders.set("Range", range);

    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      redirect: "follow",
    });

    const respHeaders = new Headers();
    const ct = upstream.headers.get("Content-Type");
    if (ct) respHeaders.set("Content-Type", ct);
    const cl = upstream.headers.get("Content-Length");
    if (cl) respHeaders.set("Content-Length", cl);
    const cr = upstream.headers.get("Content-Range");
    if (cr) respHeaders.set("Content-Range", cr);
    const etag = upstream.headers.get("ETag");
    if (etag) respHeaders.set("ETag", etag);
    respHeaders.set("Access-Control-Allow-Origin", "*");
    respHeaders.set("Cache-Control", upstream.ok ? "public, max-age=86400" : "no-store");

    return new Response(upstream.body, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch (err) {
    return jsonResponse({ error: err?.message || "HF proxy failed" }, 502, 0);
  }
}

// ---------------------------------------------------------------------------
// Stateless Alpaca Trading API CORS Relay (/api/broker/alpaca/*)
// Zero server-side key storage. Strictly allowlisted to Alpaca v2 endpoints only.
// ---------------------------------------------------------------------------
export async function handleAlpacaRelayRequest(request) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") {
    const h = brokerCorsHeaders(request);
    h["Access-Control-Allow-Headers"] =
      "Content-Type, APCA-API-KEY-ID, APCA-API-SECRET-KEY, X-Alpaca-Env";
    h["Access-Control-Allow-Methods"] = "GET, POST, DELETE, OPTIONS";
    return new Response(null, { status: 204, headers: h });
  }

  const keyId = request.headers.get("APCA-API-KEY-ID") || "";
  const secretKey = request.headers.get("APCA-API-SECRET-KEY") || "";
  if (!keyId || !secretKey) {
    return brokerJson(request, { error: "Missing Alpaca API key headers" }, 401);
  }

  const envMode = (request.headers.get("X-Alpaca-Env") || "paper").toLowerCase();
  const baseHost =
    envMode === "live" ? "https://api.alpaca.markets" : "https://paper-api.alpaca.markets";

  const prefix = "/api/broker/alpaca/";
  const subPath = url.pathname.slice(prefix.length);
  const allowedPaths = new Set(["v2/account", "v2/positions", "v2/orders"]);
  if (!allowedPaths.has(subPath) && !/^v2\/orders\/[a-zA-Z0-9-]+$/.test(subPath)) {
    return brokerJson(request, { error: `Disallowed Alpaca endpoint: ${subPath}` }, 403);
  }

  const targetUrl = `${baseHost}/${subPath}${url.search}`;
  try {
    const forwardHeaders = {
      "APCA-API-KEY-ID": keyId,
      "APCA-API-SECRET-KEY": secretKey,
      Accept: "application/json",
    };
    let bodyText;
    if (request.method === "POST") {
      forwardHeaders["Content-Type"] = "application/json";
      bodyText = await request.text();
    }
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body: bodyText,
    });
    const text = await upstream.text();
    const h = brokerCorsHeaders(request);
    h["Access-Control-Allow-Headers"] =
      "Content-Type, APCA-API-KEY-ID, APCA-API-SECRET-KEY, X-Alpaca-Env";
    return new Response(text, { status: upstream.status, headers: h });
  } catch (err) {
    return brokerJson(request, { error: err?.message || "Alpaca relay failed" }, 502);
  }
}

export async function handleFeedbackRequest(request, env) {
  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
      },
    });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, 0);
  }
  try {
    const body = await request.json();
    const message = String(body?.message || "").trim().slice(0, 2000);
    if (!message) {
      return jsonResponse({ error: "Feedback message is required" }, 400, 0);
    }
    const category = String(body?.category || "general").slice(0, 40);
    const tab = String(body?.tab || "").slice(0, 40);
    const rating = body?.rating ?? null;
    const timestamp = new Date().toISOString();

    const webhookUrl = env?.FEEDBACK_WEBHOOK_URL || "";
    if (webhookUrl) {
      const content = `**[InvestAdvisor Feedback]** (${category}${tab ? ` · ${tab}` : ""}${rating ? ` · ${rating}/5⭐` : ""})\n${message}\n_${timestamp}_`;
      await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, text: content, category, tab, rating, message, timestamp }),
      }).catch(() => {});
      return jsonResponse({ ok: true, delivered: "webhook", timestamp }, 200, 0);
    }
    return jsonResponse({ ok: true, delivered: "client_fallback", timestamp }, 200, 0);
  } catch (err) {
    return jsonResponse({ error: err?.message || "Invalid feedback payload" }, 400, 0);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/feedback") {
      return handleFeedbackRequest(request, env);
    }
    if (url.pathname.startsWith("/api/market/")) {
      return handleMarketApiRequest(request);
    }
    if (url.pathname.startsWith("/api/shariah/")) {
      return handleShariahApiRequest(request);
    }
    if (url.pathname.startsWith("/api/broker/robinhood/")) {
      return handleRobinhoodRelayRequest(request);
    }
    if (url.pathname.startsWith("/api/broker/alpaca/")) {
      return handleAlpacaRelayRequest(request);
    }
    if (url.pathname.startsWith("/api/hf-proxy/")) {
      return handleHfProxyRequest(request);
    }
    return env.ASSETS.fetch(request);
  },
};
