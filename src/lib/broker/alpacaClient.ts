/**
 * Client-Side Alpaca Paper & Live Trading Client (via Stateless Cloudflare Relay).
 * - Defaults strictly to Alpaca Paper Trading (`env: "paper"`).
 * - Keys are stored ONLY in the user's browser (Session-Only memory or AES-GCM encrypted localStorage).
 * - Never persisted on Cloudflare or logged.
 */

import {
  decryptVaultPayload,
  encryptVaultPayload,
  type EncryptedVaultEnvelope,
  type RobinhoodTokenBundle,
} from "@/lib/broker/tokenVault";
import type { AssetClass, Holding } from "@/types/finance";

export type AlpacaEnv = "paper" | "live";

export interface AlpacaCredentials {
  apiKeyId: string;
  apiSecretKey: string;
  env: AlpacaEnv;
  savedAt: string;
}

export interface AlpacaAccountSummary {
  id: string;
  accountNumber: string;
  status: string;
  env: AlpacaEnv;
  cashUsd: number;
  equityUsd: number;
  buyingPowerUsd: number;
}

export interface AlpacaSyncResult {
  account: AlpacaAccountSummary;
  holdings: Holding[];
  syncedAt: string;
}

const ALPACA_VAULT_KEY = "invest-advisor_alpaca_vault_v1";
let memoryAlpacaCreds: AlpacaCredentials | null = null;

export function getSessionAlpacaCreds(): AlpacaCredentials | null {
  return memoryAlpacaCreds;
}

export function setSessionAlpacaCreds(creds: AlpacaCredentials | null): void {
  memoryAlpacaCreds = creds;
}

export function hasPersistedAlpacaVault(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.localStorage.getItem(ALPACA_VAULT_KEY));
}

export async function saveEncryptedAlpacaVault(
  creds: AlpacaCredentials,
  passphrase: string
): Promise<void> {
  // Reuse Web Crypto PBKDF2 + AES-GCM 256-bit envelope from tokenVault
  const wrapped: RobinhoodTokenBundle = {
    accessToken: creds.apiKeyId,
    refreshToken: creds.apiSecretKey,
    scope: creds.env,
    savedAt: creds.savedAt,
  };
  const env = await encryptVaultPayload(wrapped, passphrase);
  memoryAlpacaCreds = creds;
  if (typeof window !== "undefined") {
    window.localStorage.setItem(ALPACA_VAULT_KEY, JSON.stringify(env));
  }
}

export async function unlockEncryptedAlpacaVault(
  passphrase: string
): Promise<AlpacaCredentials> {
  if (typeof window === "undefined") {
    throw new Error("Browser storage unavailable.");
  }
  const raw = window.localStorage.getItem(ALPACA_VAULT_KEY);
  if (!raw) throw new Error("No encrypted Alpaca vault found on this device.");
  const env = JSON.parse(raw) as EncryptedVaultEnvelope;
  const unwrapped = await decryptVaultPayload(env, passphrase);
  const creds: AlpacaCredentials = {
    apiKeyId: unwrapped.accessToken,
    apiSecretKey: unwrapped.refreshToken || "",
    env: unwrapped.scope === "live" ? "live" : "paper",
    savedAt: unwrapped.savedAt,
  };
  memoryAlpacaCreds = creds;
  return creds;
}

export function lockAlpacaVaultMemory(): void {
  memoryAlpacaCreds = null;
}

export function wipeAlpacaVault(): void {
  memoryAlpacaCreds = null;
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(ALPACA_VAULT_KEY);
  }
}

export class AlpacaClient {
  private creds: AlpacaCredentials;

  constructor(creds: AlpacaCredentials) {
    this.creds = creds;
  }

  private headers(withJson = false): Record<string, string> {
    const h: Record<string, string> = {
      "APCA-API-KEY-ID": this.creds.apiKeyId,
      "APCA-API-SECRET-KEY": this.creds.apiSecretKey,
      "X-Alpaca-Env": this.creds.env,
    };
    if (withJson) h["Content-Type"] = "application/json";
    return h;
  }

  async getAccount(): Promise<AlpacaAccountSummary> {
    const res = await fetch("/api/broker/alpaca/v2/account", {
      method: "GET",
      headers: this.headers(),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(
        String(json.message || json.error || `Alpaca account check failed (${res.status})`)
      );
    }
    return {
      id: String(json.id || ""),
      accountNumber: String(json.account_number || ""),
      status: String(json.status || "ACTIVE"),
      env: this.creds.env,
      cashUsd: Number(json.cash || 0) || 0,
      equityUsd: Number(json.equity || 0) || 0,
      buyingPowerUsd: Number(json.buying_power || 0) || 0,
    };
  }

  async syncPortfolio(): Promise<AlpacaSyncResult> {
    const [account, posRes] = await Promise.all([
      this.getAccount(),
      fetch("/api/broker/alpaca/v2/positions", {
        method: "GET",
        headers: this.headers(),
      }),
    ]);

    const rawPos = posRes.ok ? ((await posRes.json()) as Array<Record<string, unknown>>) : [];
    const totalPosVal = rawPos.reduce((s, p) => s + (Number(p.market_value) || 0), 0);

    const inferAssetClass = (sym: string): AssetClass => {
      if (sym === "SPSK" || sym === "BND" || sym === "AGG") return "Fixed Income";
      if (sym === "UMMA" || sym === "VXUS") return "International Equity";
      if (sym === "GLD" || sym === "IAU") return "Commodities";
      if (sym === "VNQ" || sym === "SPRE") return "Real Estate";
      return "US Equity";
    };

    const holdings: Holding[] = rawPos
      .filter((p) => Number(p.qty) > 0)
      .map((p, idx) => {
        const sym = String(p.symbol || "").toUpperCase();
        const qty = Number(p.qty || 0);
        const avgEntry = Number(p.avg_entry_price || 0);
        const curPx = Number(p.current_price || avgEntry || 1);
        const mv = Number(p.market_value || qty * curPx);
        return {
          id: `alpaca-${sym}-${idx}`,
          ticker: sym,
          name: sym,
          assetClass: inferAssetClass(sym),
          accountType: "Taxable",
          shares: qty,
          costBasisPerShare: avgEntry > 0 ? avgEntry : curPx,
          currentPrice: curPx,
          targetWeight: totalPosVal > 0 ? Number(((mv / totalPosVal) * 100).toFixed(1)) : 0,
          daysHeld: 365,
          zakatCategory: "long_term_equity",
          zakatRatio: 0.3,
        };
      });

    return {
      account,
      holdings,
      syncedAt: new Date().toISOString(),
    };
  }

  async placeOrder(params: {
    symbol: string;
    side: "buy" | "sell";
    type: "market" | "limit";
    notionalUsd: number;
    limitPrice?: number | null;
  }): Promise<Record<string, unknown>> {
    const body: Record<string, unknown> = {
      symbol: params.symbol.trim().toUpperCase(),
      side: params.side,
      type: params.type,
      time_in_force: "day",
    };
    if (params.type === "limit" && params.limitPrice && params.limitPrice > 0) {
      body.limit_price = Number(params.limitPrice.toFixed(2));
      body.qty = Number((params.notionalUsd / params.limitPrice).toFixed(4));
    } else {
      body.notional = Number(params.notionalUsd.toFixed(2));
    }

    const res = await fetch("/api/broker/alpaca/v2/orders", {
      method: "POST",
      headers: this.headers(true),
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(
        String(json.message || json.error || `Alpaca order submission failed (${res.status})`)
      );
    }
    return json;
  }
}
