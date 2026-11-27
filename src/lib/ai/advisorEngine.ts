import type {
  LocalPowerSettings,
  PortfolioAnalysis,
  StockGrowthResult,
  TaxHarvestResult,
} from "@/types/finance";
import type { MacroSnapshot, MarketSentimentSnapshot } from "@/lib/market/liveMarket";
import { APP_ID, HUB_HOME_URL } from "@/lib/hub/hubAdapter";

export const WEBLLM_HUB_URL = `${HUB_HOME_URL}/webllm-hub.js`;

export interface HubModelInfo {
  id: string;
  label: string;
  vramMB?: number;
  tier?: string;
  description?: string;
  cached?: boolean;
}

export interface WebLLMStatus {
  supported: boolean;
  loading: boolean;
  ready: boolean;
  progressText: string;
  progressPct: number;
  activeModelId: string;
  models: HubModelInfo[];
  error: string | null;
}

export const DISCLAIMER_TEXT =
  "InvestAdvisor is an analytical and educational financial modeling tool. It is not a licensed fiduciary and does not provide regulated financial, tax, or investment advice.";

export function buildQuantContextSnapshot(
  analysis: PortfolioAnalysis,
  tlh: TaxHarvestResult,
  activeStock?: StockGrowthResult | null,
  macro?: MacroSnapshot | null,
  sentiment?: MarketSentimentSnapshot | null
): string {
  const m = analysis.metrics;
  const activeTrades = analysis.rebalanceTrades.filter((t) => t.action !== "HOLD");
  const tradeLines =
    activeTrades.length > 0
      ? activeTrades
          .map(
            (t) =>
              `  - ${t.action} ${t.ticker}: $${t.dollarAmount.toLocaleString()} (~${t.estimatedShares} sh, drift ${t.driftPct >= 0 ? "+" : ""}${t.driftPct}%)`
          )
          .join("\n")
      : "  - Portfolio is within drift bands; no immediate trades required.";

  const tlhLines =
    tlh.opportunities.length > 0
      ? tlh.opportunities
          .map(
            (o) =>
              `  - ${o.ticker} (${o.term}): unrealized loss $${o.unrealizedLoss.toLocaleString()} -> est. tax savings $${o.estimatedTaxSavings.toLocaleString()} (replace w/ ${o.suggestedReplacement})`
          )
          .join("\n")
      : "  - No taxable positions exceed the loss-harvesting threshold.";

  const macroBlock = macro
    ? `\nLive Macro Environment (VIX Regime: ${macro.vixRegime} | 10Y Treasury Rf: ${macro.riskFreeRatePct}%):\n` +
      `  ${macro.indices.map((i) => `${i.label}: ${i.price}${i.unit === "%" ? "%" : ""} (${i.changePct >= 0 ? "+" : ""}${i.changePct}%)`).join(" | ")}`
    : "";

  const sentimentBlock = sentiment
    ? `\nLive Market Fear & Greed Gauge: ${sentiment.score}/100 (${sentiment.label})\n` +
      sentiment.factors.map((f) => `  - ${f.name}: ${f.score}/100 (${f.detail})`).join("\n")
    : "";

  const stockBlock = activeStock
    ? `\nActive Stock Forecast (${activeStock.ticker} - ${activeStock.name}):\n` +
      `  Current Price: $${activeStock.currentPrice} | P/E: ${activeStock.peRatio ?? "N/A"} | Beta: ${activeStock.beta} | Div Yield: ${activeStock.dividendYieldPct}%\n` +
      `  DCF Intrinsic Value: $${activeStock.dcfIntrinsicValue} (Margin of Safety ${activeStock.marginOfSafetyPct}%) | Reverse DCF Market-Implied Growth: ${activeStock.reverseDcfImpliedGrowthPct}%/yr | CAPM Discount Rate: ${activeStock.capmDiscountRatePct}%\n` +
      `  Monte Carlo Odds: ${activeStock.probPositiveReturnPct}% positive, ${activeStock.probDoublePct}% chance of 2x\n` +
      `  Scenarios: ${activeStock.scenarios.map((s) => `${s.scenario} $${s.projectedPrice} (${s.impliedCagrPct}% CAGR)`).join(" | ")}`
    : "";

  return [
    `Portfolio: ${analysis.name}`,
    `Total Value: $${m.totalValue.toLocaleString()} | Cost Basis: $${m.totalCostBasis.toLocaleString()} | Unrealized P/L: $${m.totalUnrealizedGain.toLocaleString()} (${m.totalUnrealizedGainPct}%)`,
    `Expected Return: ${m.expectedAnnualReturn}% | Volatility: ${m.annualizedVolatility}% | Sharpe: ${m.sharpeRatio} | Sortino: ${m.sortinoRatio} | Max DD: ${m.maxDrawdown}% | Beta: ${m.portfolioBeta}`,
    `Dividend Yield: ${m.weightedDividendYield}% | Expense Ratio: ${m.weightedExpenseRatio}% | HHI: ${m.herfindahlIndex}`,
    `Asset Classes (%): ${JSON.stringify(analysis.allocationByClass)}`,
    `Account Balances ($): ${JSON.stringify(analysis.balancesByAccount)}`,
    `Zakatable Value: $${analysis.zakatSummary.totalZakatableValue.toLocaleString()} (Est. 2.5% Zakat: $${analysis.zakatSummary.estimatedZakatDue.toLocaleString()})`,
    `Rebalance Actions:\n${tradeLines}`,
    `Tax-Loss Harvesting (Est. Savings $${tlh.totalEstimatedTaxSavings.toLocaleString()}):\n${tlhLines}`,
    macroBlock,
    sentimentBlock,
    stockBlock,
  ]
    .filter(Boolean)
    .join("\n");
}

export function generateDeterministicBrief(
  question: string,
  riskTolerance: string,
  horizonYears: number,
  analysis: PortfolioAnalysis,
  tlh: TaxHarvestResult,
  activeStock?: StockGrowthResult | null,
  macro?: MacroSnapshot | null,
  sentiment?: MarketSentimentSnapshot | null
): string {
  const m = analysis.metrics;
  const activeTrades = analysis.rebalanceTrades.filter((t) => t.action !== "HOLD");
  const tradeText =
    activeTrades.length > 0
      ? activeTrades
          .slice(0, 4)
          .map((t) => `${t.action} ${t.ticker} ($${t.dollarAmount.toLocaleString()})`)
          .join(", ")
      : "No immediate rebalancing trades needed";

  const lines = [
    `### Quantitative Brief (Instant Local Engine)`,
    `**Question:** ${question}`,
    "",
  ];

  if (sentiment || macro) {
    lines.push(
      `**Live Market Regime:** ${
        sentiment ? `Fear & Greed **${sentiment.score}/100 (${sentiment.label})**` : ""
      }${sentiment && macro ? " · " : ""}${
        macro ? `VIX Regime **${macro.vixRegime}** · 10Y Treasury **${macro.riskFreeRatePct}%**` : ""
      }`,
      ""
    );
  }

  lines.push(
    `**Portfolio Snapshot ($${m.totalValue.toLocaleString()} total):**`,
    `- **Risk-Adjusted Profile:** Expected return **${m.expectedAnnualReturn}%** vs. **${m.annualizedVolatility}%** volatility (Sharpe **${m.sharpeRatio}**, Sortino **${m.sortinoRatio}**, Max Drawdown **${m.maxDrawdown}%**).`,
    `- **Profile Alignment (${riskTolerance}, ${horizonYears}y horizon):** Beta **${m.portfolioBeta}**, HHI concentration **${m.herfindahlIndex}**, weighted expense ratio **${m.weightedExpenseRatio}%**, dividend yield **${m.weightedDividendYield}%**.`,
    `- **Rebalancing:** ${tradeText}.`,
    `- **Tax-Loss Harvesting:** ${
      tlh.opportunities.length > 0
        ? `${tlh.opportunities.length} taxable lot(s) with ~$${tlh.totalEstimatedTaxSavings.toLocaleString()} estimated tax savings (top: ${tlh.opportunities[0].ticker} → ${tlh.opportunities[0].suggestedReplacement}; observe 30-day wash-sale rule).`
        : "No taxable lots currently exceed your loss-harvesting threshold."
    }`,
    `- **Zakat Estimate:** Zakatable holdings total ~$${analysis.zakatSummary.totalZakatableValue.toLocaleString()} (2.5% estimate: ~$${analysis.zakatSummary.estimatedZakatDue.toLocaleString()} — verify Nisab & methodology in ZakatCalc).`
  );

  if (activeStock) {
    const base = activeStock.scenarios.find((s) => s.scenario === "Base");
    lines.push(
      `- **Individual Stock Focus (${activeStock.ticker}):** Current $${activeStock.currentPrice} vs. DCF intrinsic value $${activeStock.dcfIntrinsicValue} (${activeStock.marginOfSafetyPct}% margin of safety; Reverse DCF implies **${activeStock.reverseDcfImpliedGrowthPct}%/yr** EPS growth). Base target: $${base?.projectedPrice ?? "—"} (${base?.impliedCagrPct ?? "—"}% CAGR), with ${activeStock.probPositiveReturnPct}% Monte Carlo odds of positive return.`
    );
  }

  lines.push(
    "",
    `*Tip: Load an on-device **WebLLM** model (WebGPU) above or enable a local **Lemonade / Ollama** endpoint in Advanced Settings for conversational AI synthesis.*`
  );

  return lines.join("\n");
}

// Singleton holder for active WebLLM engine
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let activeEngine: any = null;
let loadedModelId = "";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let cachedHubSync: any = null;

export function hasWebGPUSupport(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator;
}

export async function syncHubWebLLMRegistry(): Promise<{
  models: HubModelInfo[];
  defaultModel: string;
  activeModel: string;
}> {
  const webllm = await import("@mlc-ai/web-llm");
  try {
    // Load centralized Family App Hub WebLLM registry at runtime
    const dynamicImport = new Function("u", "return import(u)") as (
      u: string
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ) => Promise<any>;
    const hubMod = await dynamicImport(WEBLLM_HUB_URL);
    const synced = await hubMod.syncWebLLMModels(webllm, { appId: APP_ID });
    cachedHubSync = synced;
    return {
      models: synced.models,
      defaultModel: synced.defaultModel,
      activeModel: synced.activeModel,
    };
  } catch {
    // Offline fallback using prebuilt WebLLM models
    const fallback: HubModelInfo[] = [
      {
        id: "Qwen2.5-3B-Instruct-q4f16_1-MLC",
        label: "Qwen 2.5 3B (Recommended — Finance & Math)",
        vramMB: 2504,
        tier: "balanced",
        description: "Strong financial reasoning & math in ~2.5 GB VRAM.",
      },
      {
        id: "SmolLM2-1.7B-Instruct-q4f16_1-MLC",
        label: "SmolLM2 1.7B (Mobile / Fast)",
        vramMB: 1774,
        tier: "mobile",
        description: "Lightweight assistant for phones and laptops.",
      },
      {
        id: "Llama-3.2-3B-Instruct-q4f16_1-MLC",
        label: "Llama 3.2 3B (Balanced Generalist)",
        vramMB: 2263,
        tier: "balanced",
        description: "Reliable instruction following and clear explanations.",
      },
    ];
    return {
      models: fallback,
      defaultModel: fallback[0].id,
      activeModel: fallback[0].id,
    };
  }
}

export async function loadWebLLMModel(
  modelId: string,
  onProgress: (text: string, pct: number) => void
): Promise<void> {
  if (activeEngine && loadedModelId === modelId) return;
  if (activeEngine && typeof activeEngine.unload === "function") {
    await activeEngine.unload();
    activeEngine = null;
    loadedModelId = "";
  }
  const webllm = await import("@mlc-ai/web-llm");
  const engine = await webllm.CreateMLCEngine(modelId, {
    appConfig: cachedHubSync?.appConfig,
    initProgressCallback: (report: { text?: string; progress?: number }) => {
      onProgress(report.text || "Loading WebLLM model...", Math.round((report.progress ?? 0) * 100));
    },
  });
  activeEngine = engine;
  loadedModelId = modelId;
  if (cachedHubSync?.selectModel) {
    try {
      cachedHubSync.selectModel(modelId);
    } catch {
      // Ignore
    }
  }
}

export async function unloadWebLLMModel(): Promise<void> {
  if (activeEngine && typeof activeEngine.unload === "function") {
    await activeEngine.unload();
  }
  activeEngine = null;
  loadedModelId = "";
}

export async function askAdvisorAI(params: {
  question: string;
  riskTolerance: string;
  horizonYears: number;
  analysis: PortfolioAnalysis;
  tlh: TaxHarvestResult;
  activeStock?: StockGrowthResult | null;
  macro?: MacroSnapshot | null;
  sentiment?: MarketSentimentSnapshot | null;
  localPower: LocalPowerSettings;
  onToken?: (partialText: string) => void;
}): Promise<{ answer: string; provider: string }> {
  const snapshot = buildQuantContextSnapshot(
    params.analysis,
    params.tlh,
    params.activeStock,
    params.macro,
    params.sentiment
  );
  const systemPrompt =
    "You are InvestAdvisor, a private local analytical investment modeling assistant inside the Family App Hub. " +
    "Provide clear, structured, quantitative commentary grounded strictly in the provided portfolio and stock metrics. " +
    "Always include a brief note that this is educational modeling and not licensed fiduciary financial or tax advice.";
  const userPrompt =
    `Investor Profile: ${params.riskTolerance} risk tolerance, ${params.horizonYears}-year horizon.\n` +
    `Question: ${params.question}\n\n` +
    `--- Quantitative Snapshot ---\n${snapshot}`;

  // 1. Prefer loaded in-browser WebLLM engine
  if (activeEngine) {
    const stream = await activeEngine.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.3,
      max_tokens: 800,
      stream: true,
    });
    let full = "";
    for await (const chunk of stream) {
      const delta = chunk.choices?.[0]?.delta?.content || "";
      if (delta) {
        full += delta;
        params.onToken?.(full);
      }
    }
    return { answer: full.trim(), provider: `WebLLM (${loadedModelId})` };
  }

  // 2. Optional Local OpenAI-Compatible Server (Lemonade Server / Ollama / llama.cpp)
  if (params.localPower.enableLocalLlmServer && params.localPower.localLlmUrl) {
    try {
      const base = params.localPower.localLlmUrl.replace(/\/+$/, "");
      const res = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: params.localPower.localLlmModel || "Qwen2.5-7B-Instruct-Hybrid",
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 800,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const content = json.choices?.[0]?.message?.content;
        if (content) {
          return {
            answer: content,
            provider: `Local Server (${params.localPower.localLlmModel || "OpenAI-compatible"})`,
          };
        }
      }
    } catch {
      // Fall through to deterministic brief
    }
  }

  // 3. Always-available deterministic quantitative brief fallback
  return {
    answer: generateDeterministicBrief(
      params.question,
      params.riskTolerance,
      params.horizonYears,
      params.analysis,
      params.tlh,
      params.activeStock,
      params.macro,
      params.sentiment
    ),
    provider: "Instant Quantitative Fallback",
  };
}
