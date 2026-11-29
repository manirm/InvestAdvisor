/**
 * Client-Side Robinhood Agentic Trading MCP Client (via Stateless Cloudflare CORS Relay).
 * - OAuth 2.1 + PKCE S256 + RFC 7591 Dynamic Client Registration
 * - Default-deny MCP tool tier classification (Tier 0 READ_ONLY, Tier 1 PREVIEW_ONLY, Tier 2 EXECUTION)
 * - Multi-account live equity sync with batched get_equity_quotes
 */

import type { AssetClass, Holding } from "@/types/finance";
import type { RobinhoodTokenBundle } from "@/lib/broker/tokenVault";

export type McpToolTier = "READ_ONLY" | "PREVIEW_ONLY" | "EXECUTION";

export interface DiscoveredMcpTool {
  name: string;
  description: string;
  tier: McpToolTier;
}

export interface BrokerAccountSummary {
  accountNumber: string;
  accountType: string;
  agenticAllowed: boolean;
  cashUsd: number;
  equityUsd: number;
}

export interface BrokerSyncResult {
  accounts: BrokerAccountSummary[];
  holdings: Holding[];
  totalEquityUsd: number;
  totalCashUsd: number;
  syncedAt: string;
}

export interface OAuthPendingSession {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  authorizationUrl: string;
  tokenEndpoint: string;
  authorizationEndpoint: string;
  registrationEndpoint: string;
}

export const DEFAULT_LOOPBACK_REDIRECT_URI =
  "http://localhost:3001/api/broker/robinhood/auth/callback";

const READ_PREFIXES = ["get_", "list_", "search_", "fetch_", "describe_", "read_", "check_"];
const PREVIEW_PREFIXES = ["preview_", "estimate_", "simulate_", "validate_", "quote_"];
const EXEC_KEYWORDS = [
  "place_",
  "cancel_",
  "modify_",
  "replace_",
  "submit_",
  "execute_",
  "transfer_",
  "withdraw_",
  "deposit_",
  "order",
];

/**
 * Default-deny MCP tool tier classifier:
 * Any unknown or ambiguous tool defaults to EXECUTION (blocked from LLM invocation).
 */
export function classifyMcpToolTier(toolName: string): McpToolTier {
  const name = toolName.trim().toLowerCase();
  if (!name) return "EXECUTION";
  if (PREVIEW_PREFIXES.some((p) => name.startsWith(p))) {
    return "PREVIEW_ONLY";
  }
  if (READ_PREFIXES.some((p) => name.startsWith(p))) {
    return "READ_ONLY";
  }
  if (EXEC_KEYWORDS.some((k) => name.includes(k))) {
    return "EXECUTION";
  }
  return "EXECUTION";
}

function base64UrlEncode(bytes: Uint8Array): string {
  let b64: string;
  if (typeof Buffer !== "undefined") {
    b64 = Buffer.from(bytes).toString("base64");
  } else {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    b64 = btoa(bin);
  }
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function generatePkcePair(): Promise<{
  codeVerifier: string;
  codeChallenge: string;
  state: string;
}> {
  const verifierBytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const stateBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const codeVerifier = base64UrlEncode(verifierBytes);
  const state = base64UrlEncode(stateBytes);
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(codeVerifier)
  );
  const codeChallenge = base64UrlEncode(new Uint8Array(digest));
  return { codeVerifier, codeChallenge, state };
}

export async function startRobinhoodOAuth(
  redirectUri = DEFAULT_LOOPBACK_REDIRECT_URI
): Promise<OAuthPendingSession> {
  const discRes = await fetch("/api/broker/robinhood/oauth/discover");
  if (!discRes.ok) {
    const err = await discRes.json().catch(() => ({}));
    throw new Error(err.error || `OAuth discovery failed (${discRes.status})`);
  }
  const meta = (await discRes.json()) as {
    resource?: string;
    authorization_endpoint: string;
    token_endpoint: string;
    registration_endpoint: string;
    scopes_supported?: string[];
  };

  // Dynamic Client Registration (RFC 7591)
  const regRes = await fetch("/api/broker/robinhood/oauth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      registration_endpoint: meta.registration_endpoint,
      client_name: "InvestAdvisor Family Hub (Local Browser)",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
    }),
  });
  if (!regRes.ok) {
    const err = await regRes.json().catch(() => ({}));
    throw new Error(err.error || `RFC 7591 registration failed (${regRes.status})`);
  }
  const regJson = (await regRes.json()) as { client_id: string };
  if (!regJson.client_id) {
    throw new Error("Robinhood registration did not return client_id.");
  }

  const { codeVerifier, codeChallenge, state } = await generatePkcePair();
  const authUrl = new URL(meta.authorization_endpoint);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", regJson.client_id);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("code_challenge", codeChallenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("state", state);
  if (meta.resource) {
    authUrl.searchParams.set("resource", meta.resource);
  }
  if (meta.scopes_supported && meta.scopes_supported.length > 0) {
    authUrl.searchParams.set("scope", meta.scopes_supported.join(" "));
  }

  return {
    state,
    codeVerifier,
    redirectUri,
    clientId: regJson.client_id,
    authorizationUrl: authUrl.toString(),
    tokenEndpoint: meta.token_endpoint,
    authorizationEndpoint: meta.authorization_endpoint,
    registrationEndpoint: meta.registration_endpoint,
  };
}

export async function completeRobinhoodOAuthFromRedirectUrl(
  pastedUrl: string,
  pending: OAuthPendingSession
): Promise<RobinhoodTokenBundle> {
  let parsed: URL;
  try {
    parsed = new URL(pastedUrl.trim());
  } catch {
    throw new Error("Please paste the full redirect URL (starting with http://localhost:3001/...).");
  }
  const code = parsed.searchParams.get("code");
  const returnedState = parsed.searchParams.get("state");
  const errorParam = parsed.searchParams.get("error");
  if (errorParam) {
    throw new Error(`Robinhood OAuth returned error: ${errorParam}`);
  }
  if (!code) {
    throw new Error("No authorization code found in the pasted URL.");
  }
  if (returnedState && returnedState !== pending.state) {
    throw new Error("OAuth state mismatch — please restart the connection flow.");
  }

  const tokenRes = await fetch("/api/broker/robinhood/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token_endpoint: pending.tokenEndpoint,
      grant_type: "authorization_code",
      code,
      redirect_uri: pending.redirectUri,
      client_id: pending.clientId,
      code_verifier: pending.codeVerifier,
    }),
  });
  if (!tokenRes.ok) {
    const err = await tokenRes.json().catch(() => ({}));
    throw new Error(err.error_description || err.error || `Token exchange failed (${tokenRes.status})`);
  }
  const tok = (await tokenRes.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
  };
  return {
    accessToken: tok.access_token,
    refreshToken: tok.refresh_token,
    expiresAt: tok.expires_in ? Date.now() + tok.expires_in * 1000 : undefined,
    clientId: pending.clientId,
    tokenEndpoint: pending.tokenEndpoint,
    authorizationEndpoint: pending.authorizationEndpoint,
    registrationEndpoint: pending.registrationEndpoint,
    scope: tok.scope,
    savedAt: new Date().toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Streamable HTTP MCP JSON-RPC Client (Stateless Relay)
// ---------------------------------------------------------------------------
let rpcCounter = 1;

export class RobinhoodMcpClient {
  private sessionId: string | null = null;
  private accessToken: string;

  constructor(accessToken: string) {
    this.accessToken = accessToken;
  }

  private async rpc(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.accessToken}`,
    };
    if (this.sessionId) {
      headers["Mcp-Session-Id"] = this.sessionId;
    }
    const res = await fetch("/api/broker/robinhood/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: rpcCounter++,
        method,
        params,
      }),
    });
    const newSession = res.headers.get("Mcp-Session-Id");
    if (newSession) this.sessionId = newSession;
    const json = (await res.json()) as {
      result?: unknown;
      error?: { message?: string };
    };
    if (!res.ok || json.error) {
      throw new Error(json.error?.message || `MCP call ${method} failed (${res.status})`);
    }
    return json.result;
  }

  async initialize(): Promise<void> {
    await this.rpc("initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "invest-advisor-family-hub", version: "1.0.0" },
    });
  }

  async listTools(): Promise<DiscoveredMcpTool[]> {
    if (!this.sessionId) await this.initialize();
    const res = (await this.rpc("tools/list", {})) as {
      tools?: Array<{ name: string; description?: string }>;
    };
    return (res?.tools ?? []).map((t) => ({
      name: t.name,
      description: t.description || "",
      tier: classifyMcpToolTier(t.name),
    }));
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    if (!this.sessionId) await this.initialize();
    const res = (await this.rpc("tools/call", { name, arguments: args })) as {
      content?: Array<{ type?: string; text?: string }>;
      isError?: boolean;
    };
    const text = res?.content?.find((c) => typeof c.text === "string")?.text ?? "";
    if (res?.isError) {
      throw new Error(text || `Robinhood MCP tool ${name} returned an error`);
    }
    if (!text) return res;
    try {
      const parsed = JSON.parse(text) as { data?: unknown };
      return parsed && typeof parsed === "object" && "data" in parsed ? parsed.data : parsed;
    } catch {
      return text;
    }
  }

  async syncPortfolio(): Promise<BrokerSyncResult> {
    const rawAccounts = await this.callTool("get_accounts", {});
    const acctList = Array.isArray(rawAccounts)
      ? rawAccounts
      : Array.isArray((rawAccounts as { results?: unknown[] })?.results)
      ? (rawAccounts as { results: unknown[] }).results
      : Array.isArray((rawAccounts as { accounts?: unknown[] })?.accounts)
      ? (rawAccounts as { accounts: unknown[] }).accounts
      : [];

    const accounts: BrokerAccountSummary[] = [];
    const rawPositions: Array<{
      symbol: string;
      quantity: number;
      avgBuyPrice: number;
      accountType: string;
    }> = [];

    for (const raw of acctList as Array<Record<string, unknown>>) {
      const accountNumber = String(raw.account_number || raw.id || "");
      if (!accountNumber) continue;
      const acctTypeStr = String(raw.brokerage_account_type || raw.type || "individual").toLowerCase();
      const agenticAllowed = Boolean(
        raw.agentic_allowed ?? acctTypeStr.includes("agentic")
      );
      let cashUsd = Number(raw.cash ?? raw.buying_power ?? 0) || 0;
      let equityUsd = 0;

      try {
        const port = (await this.callTool("get_portfolio", { account_number: accountNumber })) as Record<
          string,
          unknown
        >;
        if (port && typeof port === "object") {
          equityUsd = Number(port.equity ?? port.market_value ?? 0) || equityUsd;
          if (port.cash !== undefined) cashUsd = Number(port.cash) || cashUsd;
        }
      } catch {
        // Best-effort
      }

      try {
        const posRes = await this.callTool("get_equity_positions", {
          account_number: accountNumber,
        });
        const posArr = Array.isArray(posRes)
          ? posRes
          : Array.isArray((posRes as { results?: unknown[] })?.results)
          ? (posRes as { results: unknown[] }).results
          : Array.isArray((posRes as { positions?: unknown[] })?.positions)
          ? (posRes as { positions: unknown[] }).positions
          : [];
        for (const p of posArr as Array<Record<string, unknown>>) {
          const qty = Number(p.quantity ?? 0);
          const sym = String(p.symbol || p.ticker || "").toUpperCase();
          if (sym && qty > 0) {
            rawPositions.push({
              symbol: sym,
              quantity: qty,
              avgBuyPrice: Number(p.average_buy_price ?? p.cost_basis ?? 0) || 0,
              accountType: acctTypeStr.includes("ira")
                ? acctTypeStr.includes("roth")
                  ? "Roth"
                  : "Tax-Deferred"
                : "Taxable",
            });
          }
        }
      } catch {
        // Account may have no equity positions
      }

      accounts.push({
        accountNumber,
        accountType: acctTypeStr,
        agenticAllowed,
        cashUsd,
        equityUsd,
      });
    }

    // Batch-fetch live quotes in chunks of 25 symbols
    const uniqueSymbols = Array.from(new Set(rawPositions.map((p) => p.symbol)));
    const priceBySymbol: Record<string, number> = {};
    for (let i = 0; i < uniqueSymbols.length; i += 25) {
      const chunk = uniqueSymbols.slice(i, i + 25);
      try {
        const qRes = await this.callTool("get_equity_quotes", { symbols: chunk });
        const qArr = Array.isArray(qRes)
          ? qRes
          : Array.isArray((qRes as { results?: unknown[] })?.results)
          ? (qRes as { results: unknown[] }).results
          : Array.isArray((qRes as { quotes?: unknown[] })?.quotes)
          ? (qRes as { quotes: unknown[] }).quotes
          : [];
        for (const q of qArr as Array<Record<string, unknown>>) {
          const sym = String(q.symbol || "").toUpperCase();
          const px = Number(
            q.last_trade_price ?? q.last_extended_hours_trade_price ?? q.previous_close ?? 0
          );
          if (sym && px > 0) priceBySymbol[sym] = px;
        }
      } catch {
        // Fallback to average_buy_price
      }
    }

    const totalPosValue = rawPositions.reduce(
      (s, p) => s + p.quantity * (priceBySymbol[p.symbol] || p.avgBuyPrice || 1),
      0
    );

    const inferAssetClass = (sym: string): AssetClass => {
      if (sym === "SPSK" || sym === "BND" || sym === "AGG") return "Fixed Income";
      if (sym === "UMMA" || sym === "VXUS" || sym === "IXUS") return "International Equity";
      if (sym === "GLD" || sym === "IAU") return "Commodities";
      if (sym === "VNQ" || sym === "SPRE") return "Real Estate";
      return "US Equity";
    };

    const holdings: Holding[] = rawPositions.map((p, idx) => {
      const price = priceBySymbol[p.symbol] || p.avgBuyPrice || 1;
      const mv = p.quantity * price;
      return {
        id: `rh-${p.symbol}-${idx}`,
        ticker: p.symbol,
        name: p.symbol,
        assetClass: inferAssetClass(p.symbol),
        accountType: p.accountType as Holding["accountType"],
        shares: p.quantity,
        costBasisPerShare: p.avgBuyPrice > 0 ? p.avgBuyPrice : price,
        currentPrice: price,
        targetWeight: totalPosValue > 0 ? Number(((mv / totalPosValue) * 100).toFixed(1)) : 0,
        daysHeld: 365,
        zakatCategory: "long_term_equity",
        zakatRatio: 0.3,
      };
    });

    const totalCashUsd = accounts.reduce((s, a) => s + a.cashUsd, 0);
    return {
      accounts,
      holdings,
      totalEquityUsd: Number(totalPosValue.toFixed(2)),
      totalCashUsd: Number(totalCashUsd.toFixed(2)),
      syncedAt: new Date().toISOString(),
    };
  }
}
