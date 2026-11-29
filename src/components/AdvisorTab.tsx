import { useEffect, useState } from "react";
import { Bot, Cpu, Send, SlidersHorizontal, Trash2 } from "lucide-react";
import {
  askAdvisorAI,
  clearWebLLMCache,
  extractAdvisorTradeIdeas,
  hasWebGPUSupport,
  loadWebLLMModel,
  syncHubWebLLMRegistry,
  unloadWebLLMModel,
  type HubModelInfo,
} from "@/lib/ai/advisorEngine";
import type {
  LocalPowerSettings,
  PortfolioAnalysis,
  StockGrowthResult,
  TaxHarvestResult,
} from "@/types/finance";
import type { PortfolioShariahAudit } from "@/lib/finance/shariah";
import type { MacroSnapshot, MarketSentimentSnapshot } from "@/lib/market/liveMarket";

const QUICK_PROMPTS = [
  "Audit my portfolio risk, diversification, and top rebalancing actions.",
  "Create a Halal transition plan: which non-compliant stocks should I sell and how should I redeploy into HLAL, SPUS, UMMA, SPSK, or Halal dividend-growth stocks?",
  "How can I improve tax efficiency and harvest losses using Halal replacements without triggering wash sales?",
  "Stress-test my current individual stock forecast under higher interest rates.",
  "Summarize my readiness for Retira retirement modeling and annual ZakatCalc reporting.",
];

interface AdvisorTabProps {
  analysis: PortfolioAnalysis;
  tlh: TaxHarvestResult;
  activeStock: StockGrowthResult | null;
  macro?: MacroSnapshot | null;
  sentiment?: MarketSentimentSnapshot | null;
  shariahAudit?: PortfolioShariahAudit | null;
  localPower: LocalPowerSettings;
  prefilledQuestion?: string;
  onChangeLocalPower: (next: LocalPowerSettings) => void;
  onStageTrade?: (trade: {
    ticker: string;
    side: "BUY" | "SELL";
    notionalUsd: number;
    rationale: string;
  }) => void;
}

export function AdvisorTab({
  analysis,
  tlh,
  activeStock,
  macro,
  sentiment,
  shariahAudit,
  localPower,
  prefilledQuestion,
  onChangeLocalPower,
  onStageTrade,
}: AdvisorTabProps) {
  const [webgpuSupported] = useState(() => hasWebGPUSupport());
  const [models, setModels] = useState<HubModelInfo[]>([]);
  const [selectedModel, setSelectedModel] = useState("");
  const [loadedModel, setLoadedModel] = useState("");
  const [loadingModel, setLoadingModel] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [progressPct, setProgressPct] = useState(0);
  const [modelError, setModelError] = useState<string | null>(null);

  const [riskTolerance, setRiskTolerance] = useState("Moderate");
  const [horizonYears, setHorizonYears] = useState(15);
  const [question, setQuestion] = useState(prefilledQuestion || QUICK_PROMPTS[0]);
  const [answer, setAnswer] = useState("");
  const [providerUsed, setProviderUsed] = useState("");
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (prefilledQuestion) {
      setQuestion(prefilledQuestion);
    }
  }, [prefilledQuestion]);

  useEffect(() => {
    let mounted = true;
    syncHubWebLLMRegistry().then((reg) => {
      if (!mounted) return;
      setModels(reg.models);
      setSelectedModel(reg.activeModel || reg.defaultModel || reg.models[0]?.id || "");
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleLoadModel = async () => {
    if (!selectedModel) return;
    setLoadingModel(true);
    setModelError(null);
    setProgressPct(0);
    setProgressText("Initializing WebGPU runtime...");
    try {
      await loadWebLLMModel(selectedModel, (text, pct) => {
        setProgressText(text);
        setProgressPct(pct);
      });
      setLoadedModel(selectedModel);
      setProgressText("Model loaded on-device ✓");
      setProgressPct(100);
    } catch (e) {
      setModelError(
        e instanceof Error
          ? e.message
          : "WebLLM failed to initialize. Ensure WebGPU is enabled in your browser."
      );
    } finally {
      setLoadingModel(false);
    }
  };

  const handleUnloadModel = async () => {
    await unloadWebLLMModel();
    setLoadedModel("");
    setProgressText("");
    setProgressPct(0);
  };

  const handleAsk = async (qOverride?: string) => {
    const q = (qOverride ?? question).trim();
    if (!q) return;
    setAsking(true);
    setAnswer("");
    try {
      const res = await askAdvisorAI({
        question: q,
        riskTolerance,
        horizonYears,
        analysis,
        tlh,
        activeStock,
        macro,
        sentiment,
        shariahAudit,
        localPower,
        onToken: (partial) => setAnswer(partial),
      });
      setAnswer(res.answer);
      setProviderUsed(res.provider);
    } catch (e) {
      setAnswer(
        `Error generating response: ${e instanceof Error ? e.message : "Unknown error"}`
      );
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* On-Device WebLLM Engine Card */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">
                On-Device WebLLM Inference (Central Hub Registry)
              </h3>
              <p className="text-xs text-slate-400">
                Runs 100% privately in your browser GPU via WebGPU — zero financial data leaves your device.
              </p>
            </div>
          </div>

          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${
              loadedModel
                ? "bg-emerald-500/20 text-emerald-300"
                : webgpuSupported
                ? "bg-sky-500/15 text-sky-300"
                : "bg-amber-500/15 text-amber-300"
            }`}
          >
            {loadedModel
              ? `Ready: ${loadedModel.split("-")[0]}`
              : webgpuSupported
              ? "WebGPU Available"
              : "WebGPU Unavailable (Fallback Ready)"}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="min-w-[260px] flex-1 text-xs text-slate-300">
            Select Hub Model (synced from family-app-hub/models.json)
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              disabled={loadingModel}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                  {m.vramMB ? ` (~${(m.vramMB / 1024).toFixed(1)} GB VRAM)` : ""}
                  {m.cached ? " [Cached ✓]" : ""}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={handleLoadModel}
            disabled={!webgpuSupported || loadingModel || !selectedModel}
            className="min-h-[38px] rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            {loadingModel ? `Loading ${progressPct}%...` : loadedModel === selectedModel ? "Reload Model" : "Load WebLLM Model"}
          </button>

          {loadedModel && (
            <button
              type="button"
              onClick={handleUnloadModel}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-300 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" /> Unload
            </button>
          )}
        </div>

        {(loadingModel || progressText) && (
          <div className="mt-3 space-y-1.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-400">{progressText}</p>
          </div>
        )}

        {modelError && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
            <span className="flex-1">{modelError}</span>
            <button
              type="button"
              onClick={async () => {
                await clearWebLLMCache();
                setModelError(null);
                setProgressText("Cleared WebLLM & app caches — click Load WebLLM Model to retry.");
                setProgressPct(0);
              }}
              className="shrink-0 rounded-md border border-rose-400/40 bg-rose-500/20 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/30"
            >
              Clear WebLLM Cache
            </button>
          </div>
        )}

        {/* Optional Local Workstation Server (Lemonade / Ollama / llama.cpp) */}
        <details className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
          <summary className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-300">
            <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
            Optional Local Power Mode (Lemonade Server / Ollama / llama.cpp)
          </summary>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={localPower.enableLocalLlmServer}
                onChange={(e) =>
                  onChangeLocalPower({
                    ...localPower,
                    enableLocalLlmServer: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-emerald-500"
              />
              Use Local OpenAI-Compatible Server
            </label>
            <label className="text-xs text-slate-400">
              Server Base URL
              <input
                value={localPower.localLlmUrl}
                onChange={(e) =>
                  onChangeLocalPower({ ...localPower, localLlmUrl: e.target.value })
                }
                placeholder="http://localhost:13305/api/v1"
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
              />
            </label>
            <label className="text-xs text-slate-400">
              Model Name
              <input
                value={localPower.localLlmModel}
                onChange={(e) =>
                  onChangeLocalPower({ ...localPower, localLlmModel: e.target.value })
                }
                placeholder="Qwen2.5-7B-Instruct-Hybrid"
                className="mt-1 w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white"
              />
            </label>
          </div>
        </details>
      </div>

      {/* Advisor Chat Workspace */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bot className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">Ask InvestAdvisor AI</h3>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <select
              value={riskTolerance}
              onChange={(e) => setRiskTolerance(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
            >
              <option value="Conservative">Conservative</option>
              <option value="Moderate">Moderate</option>
              <option value="Growth">Growth</option>
              <option value="Aggressive">Aggressive</option>
            </select>
            <label className="flex items-center gap-1 text-slate-400">
              Horizon:
              <input
                type="number"
                min={1}
                max={45}
                value={horizonYears}
                onChange={(e) => setHorizonYears(Number(e.target.value) || 15)}
                className="w-14 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
              />
              yrs
            </label>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((qp) => (
            <button
              key={qp}
              type="button"
              onClick={() => {
                setQuestion(qp);
                handleAsk(qp);
              }}
              className="rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-1.5 text-left text-[11px] text-slate-300 hover:border-emerald-500/40 hover:text-white"
            >
              {qp}
            </button>
          ))}
        </div>

        <div className="mt-3 flex gap-2">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleAsk()}
            placeholder="Ask about your portfolio, rebalancing, stock growth forecast, or tax strategy..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500/60 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => handleAsk()}
            disabled={asking}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {asking ? "Thinking..." : "Ask"}
          </button>
        </div>

        {answer && (
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/80 p-4">
            <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
              <span>Response Engine: <strong className="text-emerald-400">{providerUsed || "Streaming..."}</strong></span>
              <span>
                Grounded in live portfolio
                {sentiment ? ` + Fear & Greed (${sentiment.score}/100)` : ""}
                {macro ? ` + 10Y ${macro.riskFreeRatePct}%` : ""}
                {activeStock ? ` + ${activeStock.ticker}` : ""}
              </span>
            </div>
            <div className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
              {answer}
            </div>
            {onStageTrade &&
              !asking &&
              extractAdvisorTradeIdeas(answer, shariahAudit).length > 0 && (
                <div className="mt-4 border-t border-slate-800 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-300">
                    Actionable HITL Proposal Cards (Validated by Risk Policy &amp; Halal Gate)
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {extractAdvisorTradeIdeas(answer, shariahAudit).map((idea) => (
                      <div
                        key={`${idea.side}-${idea.ticker}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 p-2.5 text-xs"
                      >
                        <div>
                          <span
                            className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              idea.side === "BUY"
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-rose-500/20 text-rose-300"
                            }`}
                          >
                            {idea.side}
                          </span>
                          <strong className="text-white">{idea.ticker}</strong>{" "}
                          <span className="text-slate-400">~${idea.notionalUsd}</span>
                          <p className="mt-0.5 text-[11px] text-slate-400">{idea.rationale}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onStageTrade(idea)}
                          className="shrink-0 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500"
                        >
                          Stage (Paper)
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </div>
        )}
      </div>
    </div>
  );
}
