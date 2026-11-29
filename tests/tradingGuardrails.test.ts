import { describe, expect, it } from "vitest";
import { classifyMcpToolTier } from "@/lib/broker/robinhoodMcp";
import { createDefaultRiskPolicy, evaluateRiskPolicy } from "@/lib/broker/riskPolicy";
import {
  decryptVaultPayload,
  encryptVaultPayload,
  type RobinhoodTokenBundle,
} from "@/lib/broker/tokenVault";
import { approveAndExecuteProposal, stageTradeProposal } from "@/lib/broker/tradingEngine";

describe("Robinhood MCP Tool Tier Classifier (Default-Deny)", () => {
  it("classifies read, preview, execution, and unknown tools safely", () => {
    expect(classifyMcpToolTier("get_accounts")).toBe("READ_ONLY");
    expect(classifyMcpToolTier("get_equity_positions")).toBe("READ_ONLY");
    expect(classifyMcpToolTier("preview_equity_order")).toBe("PREVIEW_ONLY");
    expect(classifyMcpToolTier("place_equity_order")).toBe("EXECUTION");
    expect(classifyMcpToolTier("cancel_equity_order")).toBe("EXECUTION");
    expect(classifyMcpToolTier("mystery_new_tool")).toBe("EXECUTION");
  });
});

describe("Deterministic RiskPolicyEngine & Halal Pre-Trade Gate", () => {
  it("blocks orders when Kill Switch is engaged", () => {
    const policy = { ...createDefaultRiskPolicy(), killSwitchEngaged: true };
    const res = evaluateRiskPolicy(policy, {
      ticker: "HLAL",
      side: "BUY",
      assetClass: "etf",
      orderType: "limit",
      notionalUsd: 100,
      targetAccountAgenticAllowed: true,
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
    });
    expect(res.approved).toBe(false);
    expect(res.blockingReasons.some((r) => r.includes("Kill Switch"))).toBe(true);
  });

  it("blocks orders targeting non-Agentic accounts", () => {
    const policy = createDefaultRiskPolicy();
    const res = evaluateRiskPolicy(policy, {
      ticker: "HLAL",
      side: "BUY",
      assetClass: "etf",
      orderType: "limit",
      notionalUsd: 100,
      targetAccountAgenticAllowed: false,
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
    });
    expect(res.approved).toBe(false);
    expect(res.blockingReasons.some((r) => r.includes("Agentic Account"))).toBe(true);
  });

  it("blocks BUY for non-compliant ticker but allows SELL under Halal Mode", () => {
    const policy = createDefaultRiskPolicy();
    const buyRes = evaluateRiskPolicy(policy, {
      ticker: "JPM",
      side: "BUY",
      assetClass: "equity",
      orderType: "limit",
      notionalUsd: 100,
      targetAccountAgenticAllowed: true,
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
    });
    expect(buyRes.approved).toBe(false);
    expect(buyRes.blockingReasons.some((r) => r.includes("Halal Pre-Trade Gate"))).toBe(true);

    const sellRes = evaluateRiskPolicy(policy, {
      ticker: "JPM",
      side: "SELL",
      assetClass: "equity",
      orderType: "limit",
      notionalUsd: 100,
      targetAccountAgenticAllowed: true,
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 1000,
      dailyExecutedNotionalUsd: 0,
    });
    expect(sellRes.approved).toBe(true);
  });

  it("blocks 30-day wash-sale BUY and oversized notional orders", () => {
    const policy = createDefaultRiskPolicy();
    const res = evaluateRiskPolicy(policy, {
      ticker: "HLAL",
      side: "BUY",
      assetClass: "etf",
      orderType: "limit",
      notionalUsd: 900, // > 500 cap
      targetAccountAgenticAllowed: true,
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
      recentLossSaleTickers30d: ["HLAL"],
    });
    expect(res.approved).toBe(false);
    expect(res.blockingReasons.some((r) => r.includes("Per-Order Notional"))).toBe(true);
    expect(res.blockingReasons.some((r) => r.includes("Wash-Sale"))).toBe(true);
  });
});

describe("Two-Phase HITL Trading Engine (Paper Dry-Run & Expiration)", () => {
  it("executes approved proposal in paper_dry_run and expires stale proposals", async () => {
    const policy = createDefaultRiskPolicy();
    const t0 = 1_700_000_000_000;
    const staged = stageTradeProposal({
      policy,
      mode: "paper_dry_run",
      ticker: "HLAL",
      side: "BUY",
      assetClass: "etf",
      orderType: "limit",
      notionalUsd: 100,
      rationale: "Test paper buy",
      source: "shariah_swap",
      targetAccountAgenticAllowed: true,
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
      nowMs: t0,
    });
    expect(staged.status).toBe("PENDING");

    const executed = await approveAndExecuteProposal({
      proposal: staged,
      policy,
      mode: "paper_dry_run",
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
      nowMs: t0 + 10_000,
    });
    expect(executed.status).toBe("EXECUTED_PAPER");

    const expired = await approveAndExecuteProposal({
      proposal: staged,
      policy,
      mode: "paper_dry_run",
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
      nowMs: t0 + 10 * 60 * 1000, // 10 min > 5 min TTL
    });
    expect(expired.status).toBe("EXPIRED");
  });
});

describe("Web Crypto Browser Token Vault (AES-GCM 256)", () => {
  it("encrypts and decrypts token bundles and rejects wrong passphrases", async () => {
    const bundle: RobinhoodTokenBundle = {
      accessToken: "rh_test_access_token_12345",
      refreshToken: "rh_test_refresh_67890",
      clientId: "client_abc",
      savedAt: "2026-11-28T00:00:00.000Z",
    };
    const encrypted = await encryptVaultPayload(bundle, "my-secret-passphrase");
    expect(encrypted.alg).toBe("AES-GCM");
    expect(encrypted.ciphertextB64).not.toContain("rh_test_access_token");

    const decrypted = await decryptVaultPayload(encrypted, "my-secret-passphrase");
    expect(decrypted.accessToken).toBe(bundle.accessToken);
    expect(decrypted.refreshToken).toBe(bundle.refreshToken);

    await expect(decryptVaultPayload(encrypted, "wrong-passphrase")).rejects.toThrow();
  });
});

describe("Alpaca HITL Paper/Live Guardrails", () => {
  it("routes approved Alpaca paper proposals through AlpacaClient while enforcing Halal Gate", async () => {
    const policy = createDefaultRiskPolicy();
    const t0 = 1_700_000_000_000;
    const staged = stageTradeProposal({
      policy,
      mode: "live_confirm",
      ticker: "SPUS",
      side: "BUY",
      assetClass: "etf",
      orderType: "limit",
      notionalUsd: 100,
      limitPrice: 44.2,
      rationale: "Alpaca paper test",
      source: "manual",
      targetAccountAgenticAllowed: true,
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
      nowMs: t0,
    });
    expect(staged.status).toBe("PENDING");

    let calledSymbol = "";
    const mockAlpaca = {
      placeOrder: async (args: { symbol: string }) => {
        calledSymbol = args.symbol;
        return { id: "ord_1" };
      },
    };

    const done = await approveAndExecuteProposal({
      proposal: staged,
      policy,
      mode: "live_confirm",
      broker: "alpaca",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      alpacaClient: mockAlpaca as any,
      alpacaEnv: "paper",
      portfolioTotalUsd: 10_000,
      existingPositionUsd: 0,
      dailyExecutedNotionalUsd: 0,
      nowMs: t0 + 5_000,
    });
    expect(done.status).toBe("EXECUTED_PAPER");
    expect(calledSymbol).toBe("SPUS");
  });
});
