import type { AppState, PortfolioAnalysis } from "@/types/finance";

export const APP_ID = "invest-advisor";
export const APP_NAME = "InvestAdvisor";
export const APP_VERSION = "1.0.0";
export const HUB_HOME_URL = "https://family-app-hub.m-maniruzzaman.workers.dev";
export const HUB_CORE_URL = `${HUB_HOME_URL}/hub-core.js`;

export const HUB_APPS: Record<string, string> = {
  "clear-mint": "https://clear-mint.m-maniruzzaman.workers.dev",
  "halal-screener": "https://halal-stock-screener.pages.dev/",
  retira: "https://retira-financial.m-maniruzzaman.workers.dev/",
  "zakat-calc": "https://zakatcalc-premium.vercel.app",
  "mirath-guide": "https://mirath-guide.m-maniruzzaman.workers.dev",
  "sub-radar": "https://sub-radar.m-maniruzzaman.workers.dev",
};

const STORAGE_KEY = `${APP_ID}_state_v1`;
const DIAG_KEY = `${APP_ID}_diagnostics_v1`;

export function encodeBase64Url(obj: unknown): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeBase64Url<T = unknown>(encoded: string): T {
  const base64 = String(encoded).replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4 === 0 ? "" : "=".repeat(4 - (base64.length % 4));
  const binary = atob(base64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

export function createHandoffUrl(
  targetAppId: keyof typeof HUB_APPS | string,
  payload: Record<string, unknown>
): string {
  const baseUrl = (HUB_APPS[targetAppId] ?? targetAppId).replace(/#.*$/, "");
  const encoded = encodeBase64Url({
    sourceApp: APP_ID,
    targetApp: targetAppId,
    ts: Date.now(),
    payload,
  });
  return `${baseUrl}#handoff=${encoded}`;
}

export function createTransferUrl(state: AppState): string {
  const baseUrl =
    typeof window !== "undefined" ? window.location.href.split("#")[0] : "";
  const encoded = encodeBase64Url({
    appId: APP_ID,
    ts: Date.now(),
    state,
  });
  return `${baseUrl}#state=${encoded}`;
}

export function buildRetiraHandoffPayload(analysis: PortfolioAnalysis) {
  return {
    source: APP_ID,
    totalPortfolioValue: analysis.metrics.totalValue,
    taxableBalance: analysis.balancesByAccount.Taxable,
    taxDeferredBalance: analysis.balancesByAccount["Tax-Deferred"],
    rothBalance: analysis.balancesByAccount.Roth,
    expectedAnnualReturnPct: analysis.metrics.expectedAnnualReturn,
    annualizedVolatilityPct: analysis.metrics.annualizedVolatility,
    weightedDividendYieldPct: analysis.metrics.weightedDividendYield,
    allocationByClass: analysis.allocationByClass,
  };
}

export function buildZakatHandoffPayload(analysis: PortfolioAnalysis) {
  return {
    source: APP_ID,
    totalPortfolioValue: analysis.metrics.totalValue,
    totalZakatableValue: analysis.zakatSummary.totalZakatableValue,
    estimatedZakatDue: analysis.zakatSummary.estimatedZakatDue,
    byCategory: analysis.zakatSummary.byCategory,
    holdings: analysis.holdings.map((h) => ({
      ticker: h.ticker,
      name: h.name,
      shares: h.shares,
      marketValue: h.marketValue,
      zakatCategory: h.zakatCategory,
      zakatableValue: h.zakatableValue,
    })),
  };
}

export function buildHalalScreenerHandoffPayload(tickers: string[]) {
  return {
    source: APP_ID,
    tickers: Array.from(new Set(tickers.map((t) => t.trim().toUpperCase()).filter(Boolean))),
  };
}

export function buildMirathHandoffPayload(analysis: PortfolioAnalysis) {
  return {
    source: APP_ID,
    investmentsTaxable: analysis.balancesByAccount.Taxable,
    retirementTaxDeferred: analysis.balancesByAccount["Tax-Deferred"],
    retirementRoth: analysis.balancesByAccount.Roth,
    totalInvestmentAssets: analysis.metrics.totalValue,
  };
}

export function loadLocalState(defaultState: AppState): AppState {
  if (typeof localStorage === "undefined") return defaultState;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState;
    const parsed = JSON.parse(raw);
    const data = parsed && typeof parsed === "object" && "data" in parsed ? parsed.data : parsed;
    return {
      ...defaultState,
      ...data,
      localPower: {
        ...defaultState.localPower,
        ...(data?.localPower ?? {}),
      },
    };
  } catch {
    return defaultState;
  }
}

export function saveLocalState(state: AppState): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        __version: 1,
        updatedAt: new Date().toISOString(),
        data: state,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function createBackupEnvelope(state: AppState) {
  return {
    hubSchemaVersion: "1.0",
    appId: APP_ID,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    data: state,
  };
}

export function downloadBackupFile(state: AppState): void {
  const envelope = createBackupEnvelope(state);
  const datePart = envelope.exportedAt.slice(0, 10);
  const blob = new Blob([JSON.stringify(envelope, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${APP_ID}-backup-${datePart}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseBackupFile(rawText: string, defaultState: AppState): AppState {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid backup file format.");
  }
  const isEnvelope = "hubSchemaVersion" in parsed && "data" in parsed && "appId" in parsed;
  if (isEnvelope && parsed.appId !== APP_ID) {
    throw new Error(`Backup belongs to "${parsed.appId}", expected "${APP_ID}".`);
  }
  const data = isEnvelope ? parsed.data : parsed;
  if (!data?.portfolio?.holdings || !Array.isArray(data.portfolio.holdings)) {
    throw new Error("Backup is missing valid portfolio holdings.");
  }
  return {
    ...defaultState,
    ...data,
    localPower: {
      ...defaultState.localPower,
      ...(data.localPower ?? {}),
    },
  };
}

export interface IncomingHashMessage {
  type: "state" | "handoff";
  sourceApp?: string;
  state?: AppState;
  payload?: Record<string, unknown>;
}

export function consumeIncomingHash(): IncomingHashMessage | null {
  if (typeof window === "undefined" || !window.location.hash) return null;
  const hash = window.location.hash.slice(1);
  const params = new URLSearchParams(hash);
  let result: IncomingHashMessage | null = null;

  if (params.has("state")) {
    try {
      const decoded = decodeBase64Url<{ state?: AppState }>(params.get("state") || "");
      if (decoded?.state) {
        result = { type: "state", state: decoded.state };
      }
    } catch {
      // Ignore malformed hash
    }
  } else if (params.has("handoff")) {
    try {
      const decoded = decodeBase64Url<{ sourceApp?: string; payload?: Record<string, unknown> }>(
        params.get("handoff") || ""
      );
      if (decoded?.payload) {
        result = {
          type: "handoff",
          sourceApp: decoded.sourceApp,
          payload: decoded.payload,
        };
      }
    } catch {
      // Ignore malformed hash
    }
  }

  if (result && window.history?.replaceState) {
    window.history.replaceState(
      null,
      document.title,
      window.location.pathname + window.location.search
    );
  }
  return result;
}

function redactSensitiveText(input: string): string {
  return String(input || "")
    .replace(/#(state|handoff)=[A-Za-z0-9+/=%_-]+/g, "#$1=[REDACTED]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[EMAIL_REDACTED]")
    .replace(/\b\d{4,}\b/g, "[NUM_REDACTED]");
}

export function registerGlobalDiagnostics(): void {
  if (typeof window === "undefined") return;
  const record = (type: string, msg: string) => {
    try {
      const prev = JSON.parse(localStorage.getItem(DIAG_KEY) || "[]");
      const next = [
        { ts: new Date().toISOString(), type, message: redactSensitiveText(msg).slice(0, 260) },
        ...(Array.isArray(prev) ? prev : []),
      ].slice(0, 15);
      localStorage.setItem(DIAG_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  };
  window.addEventListener("error", (e) => record("runtime_error", e.message || "Unknown error"));
  window.addEventListener("unhandledrejection", (e) =>
    record("unhandled_rejection", String(e.reason?.message || e.reason || "Unhandled rejection"))
  );
}

export function buildRedactedDiagnosticReport(): string {
  let errors: Array<{ ts: string; type: string; message: string }> = [];
  try {
    errors = JSON.parse(localStorage.getItem(DIAG_KEY) || "[]");
  } catch {
    errors = [];
  }
  const hasWebGPU = typeof navigator !== "undefined" && "gpu" in navigator;
  const screen =
    typeof window !== "undefined"
      ? `${window.innerWidth}x${window.innerHeight} (dpr:${window.devicePixelRatio || 1})`
      : "unknown";
  const errLines =
    errors.length === 0
      ? "  None recorded ✓"
      : errors
          .slice(0, 5)
          .map((e, i) => `  ${i + 1}. [${e.ts}] ${e.type}: ${e.message}`)
          .join("\n");

  return [
    "=== Family App Hub Diagnostic Report ===",
    `App: ${APP_ID} (v${APP_VERSION})`,
    `Time: ${new Date().toISOString()}`,
    `Screen: ${screen} | WebGPU: ${hasWebGPU}`,
    `Browser: ${typeof navigator !== "undefined" ? navigator.userAgent : "unknown"}`,
    `Recent Errors (${errors.length}):`,
    errLines,
  ].join("\n");
}
