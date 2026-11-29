/**
 * Two-Phase Human-in-the-Loop (HITL) Trading Engine & Immutable Local Audit Log.
 * - Defaults strictly to `paper_dry_run`.
 * - Proposals expire after 5 minutes and require explicit human click to execute.
 */

import {
  evaluateRiskPolicy,
  type RiskPolicyConfig,
  type RiskPolicyEvaluation,
} from "@/lib/broker/riskPolicy";
import type { AlpacaClient } from "@/lib/broker/alpacaClient";
import type { RobinhoodMcpClient } from "@/lib/broker/robinhoodMcp";
import type { ShariahFundamentals } from "@/lib/finance/shariah";

export type ExecutionMode = "paper_dry_run" | "live_confirm";

export type ProposalStatus =
  | "PENDING"
  | "EXECUTED_PAPER"
  | "EXECUTED_LIVE"
  | "REJECTED"
  | "EXPIRED"
  | "BLOCKED";

export interface TradeOrderProposal {
  id: string;
  createdAt: string;
  expiresAt: string;
  ticker: string;
  side: "BUY" | "SELL";
  assetClass: "equity" | "etf";
  orderType: "limit" | "market";
  notionalUsd: number;
  limitPrice: number | null;
  referencePrice: number | null;
  rationale: string;
  source: "manual" | "shariah_swap" | "tlh_swap" | "webllm_plan";
  status: ProposalStatus;
  evaluation: RiskPolicyEvaluation;
  executionNote?: string;
}

export interface TradeAuditEntry {
  timestamp: string;
  event:
    | "PROPOSAL_STAGED"
    | "PROPOSAL_BLOCKED"
    | "PROPOSAL_APPROVED_PAPER"
    | "PROPOSAL_APPROVED_LIVE"
    | "PROPOSAL_REJECTED"
    | "PROPOSAL_EXPIRED"
    | "MODE_CHANGED"
    | "KILL_SWITCH_TOGGLED";
  proposalId?: string;
  ticker?: string;
  side?: "BUY" | "SELL";
  notionalUsd?: number;
  mode: ExecutionMode;
  detail: string;
}

const AUDIT_STORAGE_KEY = "invest-advisor_trade_audit_v1";
const PAPER_TRADES_STORAGE_KEY = "invest-advisor_paper_trades_v1";
const WASH_SALE_STORAGE_KEY = "invest-advisor_wash_sale_30d_v1";
const PROPOSAL_TTL_MS = 5 * 60 * 1000; // 5 minutes

export interface PaperTradePosition {
  id: string;
  executedAt: string;
  ticker: string;
  side: "BUY" | "SELL";
  notionalUsd: number;
  entryPrice: number;
  shares: number;
  rationale: string;
}

export interface WashSaleRecord {
  ticker: string;
  soldAt: string; // ISO
  expiresAt: string; // ISO (+30 days)
  note: string;
}

export function loadPaperTrades(): PaperTradePosition[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PAPER_TRADES_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PaperTradePosition[]) : [];
  } catch {
    return [];
  }
}

export function savePaperTrade(trade: PaperTradePosition): PaperTradePosition[] {
  const next = [trade, ...loadPaperTrades()].slice(0, 100);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(PAPER_TRADES_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function clearPaperTrades(): void {
  if (typeof window !== "undefined") {
    window.localStorage.removeItem(PAPER_TRADES_STORAGE_KEY);
  }
}

export function loadActiveWashSales(nowMs = Date.now()): Array<WashSaleRecord & { daysRemaining: number }> {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(WASH_SALE_STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as WashSaleRecord[]) : [];
    return list
      .map((r) => {
        const daysRemaining = Math.ceil((Date.parse(r.expiresAt) - nowMs) / 86_400_000);
        return { ...r, daysRemaining };
      })
      .filter((r) => r.daysRemaining > 0);
  } catch {
    return [];
  }
}

export function recordWashSaleLoss(
  ticker: string,
  note = "Loss-harvesting sale",
  nowMs = Date.now()
): Array<WashSaleRecord & { daysRemaining: number }> {
  const sym = ticker.trim().toUpperCase();
  const soldAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + 30 * 86_400_000).toISOString();
  const existing = loadActiveWashSales(nowMs).filter((r) => r.ticker !== sym);
  const next: WashSaleRecord[] = [
    { ticker: sym, soldAt, expiresAt, note },
    ...existing.map(({ ticker: t, soldAt: s, expiresAt: e, note: n }) => ({
      ticker: t,
      soldAt: s,
      expiresAt: e,
      note: n,
    })),
  ];
  if (typeof window !== "undefined") {
    window.localStorage.setItem(WASH_SALE_STORAGE_KEY, JSON.stringify(next));
  }
  return loadActiveWashSales(nowMs);
}

export function loadAuditLog(): TradeAuditEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(AUDIT_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as TradeAuditEntry[]) : [];
  } catch {
    return [];
  }
}

export function appendAuditEntry(entry: TradeAuditEntry): TradeAuditEntry[] {
  const existing = loadAuditLog();
  const next = [entry, ...existing].slice(0, 500);
  if (typeof window !== "undefined") {
    window.localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(next));
  }
  return next;
}

export function exportAuditLogAsJsonl(entries: TradeAuditEntry[]): string {
  return entries.map((e) => JSON.stringify(e)).join("\n");
}

export function stageTradeProposal(params: {
  policy: RiskPolicyConfig;
  mode: ExecutionMode;
  ticker: string;
  side: "BUY" | "SELL";
  assetClass: "equity" | "etf";
  orderType: "limit" | "market";
  notionalUsd: number;
  limitPrice?: number | null;
  referencePrice?: number | null;
  rationale: string;
  source: TradeOrderProposal["source"];
  targetAccountAgenticAllowed: boolean;
  portfolioTotalUsd: number;
  existingPositionUsd: number;
  dailyExecutedNotionalUsd: number;
  recentLossSaleTickers30d?: string[];
  shariahFundamentals?: ShariahFundamentals | null;
  nowMs?: number;
}): TradeOrderProposal {
  const now = params.nowMs ?? Date.now();
  const ticker = params.ticker.trim().toUpperCase();
  const evaluation = evaluateRiskPolicy(params.policy, {
    ticker,
    side: params.side,
    assetClass: params.assetClass,
    orderType: params.orderType,
    notionalUsd: params.notionalUsd,
    limitPrice: params.limitPrice ?? null,
    referencePrice: params.referencePrice ?? null,
    targetAccountAgenticAllowed: params.targetAccountAgenticAllowed,
    portfolioTotalUsd: params.portfolioTotalUsd,
    existingPositionUsd: params.existingPositionUsd,
    dailyExecutedNotionalUsd: params.dailyExecutedNotionalUsd,
    recentLossSaleTickers30d: params.recentLossSaleTickers30d,
    shariahFundamentals: params.shariahFundamentals,
  });

  const proposal: TradeOrderProposal = {
    id: `prop-${now}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + PROPOSAL_TTL_MS).toISOString(),
    ticker,
    side: params.side,
    assetClass: params.assetClass,
    orderType: params.orderType,
    notionalUsd: Number(params.notionalUsd.toFixed(2)),
    limitPrice: params.limitPrice ?? null,
    referencePrice: params.referencePrice ?? null,
    rationale: params.rationale,
    source: params.source,
    status: evaluation.approved ? "PENDING" : "BLOCKED",
    evaluation,
  };

  appendAuditEntry({
    timestamp: proposal.createdAt,
    event: evaluation.approved ? "PROPOSAL_STAGED" : "PROPOSAL_BLOCKED",
    proposalId: proposal.id,
    ticker,
    side: params.side,
    notionalUsd: proposal.notionalUsd,
    mode: params.mode,
    detail: evaluation.approved
      ? `Staged ${params.side} ${ticker} ($${proposal.notionalUsd}) via ${params.source}`
      : `Blocked: ${evaluation.blockingReasons.join(" | ")}`,
  });

  return proposal;
}

export async function approveAndExecuteProposal(params: {
  proposal: TradeOrderProposal;
  policy: RiskPolicyConfig;
  mode: ExecutionMode;
  broker?: "robinhood" | "alpaca";
  agenticAccountNumber?: string | null;
  mcpClient?: RobinhoodMcpClient | null;
  alpacaClient?: AlpacaClient | null;
  alpacaEnv?: "paper" | "live";
  portfolioTotalUsd: number;
  existingPositionUsd: number;
  dailyExecutedNotionalUsd: number;
  nowMs?: number;
}): Promise<TradeOrderProposal> {
  const now = params.nowMs ?? Date.now();
  const { proposal } = params;

  if (proposal.status !== "PENDING") {
    throw new Error(`Proposal is not pending (current status: ${proposal.status}).`);
  }
  if (now > Date.parse(proposal.expiresAt)) {
    const expired: TradeOrderProposal = {
      ...proposal,
      status: "EXPIRED",
      executionNote: "Proposal expired after 5-minute HITL safety window.",
    };
    appendAuditEntry({
      timestamp: new Date(now).toISOString(),
      event: "PROPOSAL_EXPIRED",
      proposalId: proposal.id,
      ticker: proposal.ticker,
      side: proposal.side,
      notionalUsd: proposal.notionalUsd,
      mode: params.mode,
      detail: expired.executionNote || "Expired",
    });
    return expired;
  }

  // Re-evaluate RiskPolicyEngine right before execution
  const recheck = evaluateRiskPolicy(params.policy, {
    ticker: proposal.ticker,
    side: proposal.side,
    assetClass: proposal.assetClass,
    orderType: proposal.orderType,
    notionalUsd: proposal.notionalUsd,
    limitPrice: proposal.limitPrice,
    referencePrice: proposal.referencePrice,
    targetAccountAgenticAllowed:
      params.mode === "paper_dry_run" ||
      params.broker === "alpaca" ||
      Boolean(params.agenticAccountNumber),
    portfolioTotalUsd: params.portfolioTotalUsd,
    existingPositionUsd: params.existingPositionUsd,
    dailyExecutedNotionalUsd: params.dailyExecutedNotionalUsd,
  });

  if (!recheck.approved) {
    const blocked: TradeOrderProposal = {
      ...proposal,
      status: "BLOCKED",
      evaluation: recheck,
      executionNote: recheck.blockingReasons.join(" | "),
    };
    appendAuditEntry({
      timestamp: new Date(now).toISOString(),
      event: "PROPOSAL_BLOCKED",
      proposalId: proposal.id,
      ticker: proposal.ticker,
      side: proposal.side,
      notionalUsd: proposal.notionalUsd,
      mode: params.mode,
      detail: `Re-check blocked: ${blocked.executionNote}`,
    });
    return blocked;
  }

  // Paper Dry-Run Execution (Default)
  if (params.mode === "paper_dry_run") {
    const refPx =
      proposal.limitPrice && proposal.limitPrice > 0
        ? proposal.limitPrice
        : proposal.referencePrice && proposal.referencePrice > 0
        ? proposal.referencePrice
        : 50;
    savePaperTrade({
      id: proposal.id,
      executedAt: new Date(now).toISOString(),
      ticker: proposal.ticker,
      side: proposal.side,
      notionalUsd: proposal.notionalUsd,
      entryPrice: Number(refPx.toFixed(2)),
      shares: Number((proposal.notionalUsd / refPx).toFixed(4)),
      rationale: proposal.rationale,
    });
    const simulated: TradeOrderProposal = {
      ...proposal,
      status: "EXECUTED_PAPER",
      executionNote: `Simulated ${proposal.side} ${proposal.ticker} ($${proposal.notionalUsd}) in Paper Dry-Run Sandbox — no real funds used.`,
    };
    appendAuditEntry({
      timestamp: new Date(now).toISOString(),
      event: "PROPOSAL_APPROVED_PAPER",
      proposalId: proposal.id,
      ticker: proposal.ticker,
      side: proposal.side,
      notionalUsd: proposal.notionalUsd,
      mode: params.mode,
      detail: simulated.executionNote || "Paper executed",
    });
    return simulated;
  }

  // Alpaca Execution (Paper or Live via stateless Cloudflare relay)
  if (params.broker === "alpaca") {
    if (!params.alpacaClient) {
      throw new Error("Connect and unlock your Alpaca account before submitting orders.");
    }
    const envLabel = params.alpacaEnv === "live" ? "LIVE" : "PAPER";
    await params.alpacaClient.placeOrder({
      symbol: proposal.ticker,
      side: proposal.side.toLowerCase() as "buy" | "sell",
      type: proposal.orderType,
      notionalUsd: proposal.notionalUsd,
      limitPrice: proposal.limitPrice,
    });
    const status = params.alpacaEnv === "live" ? "EXECUTED_LIVE" : "EXECUTED_PAPER";
    const done: TradeOrderProposal = {
      ...proposal,
      status,
      executionNote: `Submitted Alpaca ${envLabel} ${proposal.side} ${proposal.ticker} ($${proposal.notionalUsd}).`,
    };
    appendAuditEntry({
      timestamp: new Date(now).toISOString(),
      event: params.alpacaEnv === "live" ? "PROPOSAL_APPROVED_LIVE" : "PROPOSAL_APPROVED_PAPER",
      proposalId: proposal.id,
      ticker: proposal.ticker,
      side: proposal.side,
      notionalUsd: proposal.notionalUsd,
      mode: params.mode,
      detail: done.executionNote || "Alpaca executed",
    });
    return done;
  }

  // Live Execution via Robinhood MCP Tier 2 place_equity_order (Dedicated Agentic Account Only)
  if (!params.mcpClient || !params.agenticAccountNumber) {
    throw new Error(
      "Live execution requires an unlocked Robinhood MCP connection and a dedicated Agentic Trading Account."
    );
  }

  const orderArgs: Record<string, unknown> = {
    account_number: params.agenticAccountNumber,
    symbol: proposal.ticker,
    side: proposal.side.toLowerCase(),
    type: proposal.orderType,
    time_in_force: "gfd",
  };
  if (proposal.orderType === "limit" && proposal.limitPrice && proposal.limitPrice > 0) {
    orderArgs.price = proposal.limitPrice;
    orderArgs.quantity = Number((proposal.notionalUsd / proposal.limitPrice).toFixed(4));
  } else {
    orderArgs.dollar_amount = proposal.notionalUsd;
  }

  await params.mcpClient.callTool("place_equity_order", orderArgs);

  const liveDone: TradeOrderProposal = {
    ...proposal,
    status: "EXECUTED_LIVE",
    executionNote: `Submitted LIVE ${proposal.side} ${proposal.ticker} ($${proposal.notionalUsd}) to Robinhood Agentic Account.`,
  };
  appendAuditEntry({
    timestamp: new Date(now).toISOString(),
    event: "PROPOSAL_APPROVED_LIVE",
    proposalId: proposal.id,
    ticker: proposal.ticker,
    side: proposal.side,
    notionalUsd: proposal.notionalUsd,
    mode: params.mode,
    detail: liveDone.executionNote || "Live executed",
  });
  return liveDone;
}
