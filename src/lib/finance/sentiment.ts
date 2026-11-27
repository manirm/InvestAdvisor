export interface RawNewsItem {
  title: string;
  publisher: string;
  link: string;
  publishedAt: string;
}

export interface ScoredNewsItem extends RawNewsItem {
  score: number; // -100 to +100
  label: "Bullish" | "Neutral" | "Bearish";
}

export interface NewsSentimentSummary {
  score: number; // -100 to +100
  label: "Bullish" | "Neutral" | "Bearish";
  bullishCount: number;
  neutralCount: number;
  bearishCount: number;
  items: ScoredNewsItem[];
}

export interface ContrarianVerdict {
  badge: string;
  tone: "caution" | "opportunity" | "aligned" | "neutral";
  explanation: string;
}

const BULLISH_TERMS: Array<[RegExp, number]> = [
  [/\b(upgrade|upgrades|upgraded|outperform|overweight|strong buy|top pick)\b/i, 35],
  [/\b(beat|beats|beating|blowout|record revenue|record earnings|raises guidance|raises outlook)\b/i, 30],
  [/\b(surge|surges|soar|soars|rally|rallies|breakout|all-time high|buyback|dividend hike)\b/i, 25],
  [/\b(growth|bullish|optimistic|momentum|ai boom|partnership|expansion|strong demand)\b/i, 18],
];

const BEARISH_TERMS: Array<[RegExp, number]> = [
  [/\b(downgrade|downgrades|downgraded|underperform|underweight|sell rating)\b/i, -35],
  [/\b(miss|misses|missed|cuts guidance|cuts outlook|slashed|profit warning|layoffs)\b/i, -30],
  [/\b(plunge|plunges|crash|tumble|tumbles|slump|sell-off|selloff|drop|drops|falls)\b/i, -25],
  [/\b(lawsuit|antitrust|probe|investigation|recession|bubble|overvalued|tariff|risk|bearish|headwind)\b/i, -18],
];

export function scoreHeadlineSentiment(title: string): {
  score: number;
  label: "Bullish" | "Neutral" | "Bearish";
} {
  let raw = 0;
  for (const [re, weight] of BULLISH_TERMS) {
    if (re.test(title)) raw += weight;
  }
  for (const [re, weight] of BEARISH_TERMS) {
    if (re.test(title)) raw += weight;
  }
  const score = Math.max(-100, Math.min(100, raw));
  const label = score >= 15 ? "Bullish" : score <= -15 ? "Bearish" : "Neutral";
  return { score, label };
}

export function analyzeNewsSentiment(headlines: RawNewsItem[]): NewsSentimentSummary {
  const items: ScoredNewsItem[] = headlines.map((h) => {
    const s = scoreHeadlineSentiment(h.title);
    return { ...h, score: s.score, label: s.label };
  });

  if (items.length === 0) {
    return {
      score: 0,
      label: "Neutral",
      bullishCount: 0,
      neutralCount: 0,
      bearishCount: 0,
      items: [],
    };
  }

  const avg = Math.round(items.reduce((sum, i) => sum + i.score, 0) / items.length);
  const label = avg >= 12 ? "Bullish" : avg <= -12 ? "Bearish" : "Neutral";

  return {
    score: avg,
    label,
    bullishCount: items.filter((i) => i.label === "Bullish").length,
    neutralCount: items.filter((i) => i.label === "Neutral").length,
    bearishCount: items.filter((i) => i.label === "Bearish").length,
    items,
  };
}

/**
 * Cross-checks market/news sentiment against fundamental DCF Margin of Safety and RSI
 * to help filter Market Guru hype from fundamental reality.
 */
export function evaluateContrarianSignal(params: {
  marketFearGreed?: number | null;
  newsScore: number;
  marginOfSafetyPct: number;
  rsi14?: number | null;
}): ContrarianVerdict {
  const fg = params.marketFearGreed ?? 50;
  const rsi = params.rsi14 ?? 50;

  if ((params.newsScore >= 15 || fg >= 70 || rsi >= 70) && params.marginOfSafetyPct < -10) {
    return {
      badge: "Contrarian Caution — Hype Above Valuation",
      tone: "caution",
      explanation:
        "Sentiment or momentum is elevated while DCF Margin of Safety is negative. Avoid chasing guru headlines; verify whether market-implied growth is realistic.",
    };
  }

  if ((params.newsScore <= -10 || fg <= 35 || rsi <= 35) && params.marginOfSafetyPct >= 10) {
    return {
      badge: "Contrarian Opportunity — Fear Discount",
      tone: "opportunity",
      explanation:
        "Headline or broad market sentiment is fearful while DCF shows a positive Margin of Safety. Worth deeper fundamental research.",
    };
  }

  if (params.newsScore >= 12 && params.marginOfSafetyPct >= 0) {
    return {
      badge: "Momentum & Fundamentals Aligned",
      tone: "aligned",
      explanation:
        "Positive news flow is supported by reasonable DCF valuation assumptions.",
    };
  }

  return {
    badge: "Balanced Sentiment & Valuation",
    tone: "neutral",
    explanation:
      "No extreme divergence between market/guru sentiment and fundamental valuation right now.",
  };
}
