/**
 * Deterministic Pre-Trade Risk Policy Engine + Halal Pre-Trade Gate.
 * Pure TypeScript (zero DOM/React deps). Every staged & approved order MUST pass.
 */

import {
  checkHalalTradeGate,
  type ShariahFundamentals,
  type ShariahStandard,
} from "@/lib/finance/shariah";

export interface RiskPolicyConfig {
  killSwitchEngaged: boolean;
  halalModeEnabled: boolean;
  shariahStandard: ShariahStandard;
  maxOrderNotionalUsd: number;
  maxDailyNotionalUsd: number;
  maxPositionConcentrationPct: number;
  maxLimitDeviationPct: number;
  allowedAssetClasses: Array<"equity" | "etf">;
  enforceWashSaleGuard: boolean;
  requireAgenticAccount: boolean;
}

export interface TradeOrderCheckInput {
  ticker: string;
  side: "BUY" | "SELL";
  assetClass: "equity" | "etf" | "option" | "crypto" | "margin";
  orderType: "limit" | "market";
  notionalUsd: number;
  limitPrice?: number | null;
  referencePrice?: number | null;
  targetAccountAgenticAllowed: boolean;
  portfolioTotalUsd: number;
  existingPositionUsd: number;
  dailyExecutedNotionalUsd: number;
  recentLossSaleTickers30d?: string[];
  shariahFundamentals?: ShariahFundamentals | null;
}

export interface RiskCheckItem {
  rule: string;
  passed: boolean;
  detail: string;
}

export interface RiskPolicyEvaluation {
  approved: boolean;
  checks: RiskCheckItem[];
  blockingReasons: string[];
}

export function createDefaultRiskPolicy(): RiskPolicyConfig {
  return {
    killSwitchEngaged: false,
    halalModeEnabled: true,
    shariahStandard: "AAOIFI",
    maxOrderNotionalUsd: 500,
    maxDailyNotionalUsd: 1500,
    maxPositionConcentrationPct: 25,
    maxLimitDeviationPct: 5,
    allowedAssetClasses: ["equity", "etf"],
    enforceWashSaleGuard: true,
    requireAgenticAccount: true,
  };
}

export function evaluateRiskPolicy(
  policy: RiskPolicyConfig,
  order: TradeOrderCheckInput
): RiskPolicyEvaluation {
  const checks: RiskCheckItem[] = [];
  const sym = order.ticker.trim().toUpperCase();

  // 1. Kill Switch
  checks.push({
    rule: "Kill Switch",
    passed: !policy.killSwitchEngaged,
    detail: policy.killSwitchEngaged
      ? "Emergency Kill Switch is ENGAGED — all order staging and execution blocked."
      : "Kill switch is disengaged.",
  });

  // 2. Dedicated Agentic Account Isolation
  const acctOk = !policy.requireAgenticAccount || order.targetAccountAgenticAllowed;
  checks.push({
    rule: "Agentic Account Isolation",
    passed: acctOk,
    detail: acctOk
      ? "Order targets Robinhood's dedicated Agentic Trading Account."
      : "Blocked: Orders must strictly target the dedicated Agentic Trading Account (never primary or retirement accounts).",
  });

  // 3. Allowed Asset Class
  const classAllowed =
    (order.assetClass === "equity" || order.assetClass === "etf") &&
    policy.allowedAssetClasses.includes(order.assetClass);
  checks.push({
    rule: "Allowed Asset Class",
    passed: classAllowed,
    detail: classAllowed
      ? `Asset class '${order.assetClass}' is allowed.`
      : `Blocked: Asset class '${order.assetClass}' is not allowed by risk policy.`,
  });

  // 4. Positive & Per-Order Notional Cap
  const notionalOk = order.notionalUsd > 0 && order.notionalUsd <= policy.maxOrderNotionalUsd;
  checks.push({
    rule: "Per-Order Notional Cap",
    passed: notionalOk,
    detail: notionalOk
      ? `$${order.notionalUsd.toFixed(2)} <= $${policy.maxOrderNotionalUsd.toFixed(2)} cap.`
      : `Blocked: Order notional $${order.notionalUsd.toFixed(2)} exceeds $${policy.maxOrderNotionalUsd.toFixed(2)} limit.`,
  });

  // 5. Daily Notional Cap
  const projectedDaily = order.dailyExecutedNotionalUsd + order.notionalUsd;
  const dailyOk = projectedDaily <= policy.maxDailyNotionalUsd;
  checks.push({
    rule: "Daily Notional Cap",
    passed: dailyOk,
    detail: dailyOk
      ? `Projected daily total $${projectedDaily.toFixed(2)} <= $${policy.maxDailyNotionalUsd.toFixed(2)}.`
      : `Blocked: Daily notional $${projectedDaily.toFixed(2)} exceeds $${policy.maxDailyNotionalUsd.toFixed(2)} cap.`,
  });

  // 6. Position Concentration Cap (BUY only)
  if (order.side === "BUY" && order.portfolioTotalUsd > 0) {
    const newPos = order.existingPositionUsd + order.notionalUsd;
    const newTotal = order.portfolioTotalUsd + order.notionalUsd;
    const concPct = (newPos / newTotal) * 100;
    const concOk = concPct <= policy.maxPositionConcentrationPct;
    checks.push({
      rule: "Position Concentration Cap",
      passed: concOk,
      detail: concOk
        ? `Post-trade weight ${concPct.toFixed(1)}% <= ${policy.maxPositionConcentrationPct}% limit.`
        : `Blocked: Post-trade concentration ${concPct.toFixed(1)}% exceeds ${policy.maxPositionConcentrationPct}% cap.`,
    });
  }

  // 7. Limit Price Deviation Check
  if (
    order.orderType === "limit" &&
    order.limitPrice &&
    order.limitPrice > 0 &&
    order.referencePrice &&
    order.referencePrice > 0
  ) {
    const devPct = Math.abs((order.limitPrice - order.referencePrice) / order.referencePrice) * 100;
    const devOk = devPct <= policy.maxLimitDeviationPct;
    checks.push({
      rule: "Limit Price Deviation",
      passed: devOk,
      detail: devOk
        ? `Limit price deviation ${devPct.toFixed(2)}% <= ${policy.maxLimitDeviationPct}%.`
        : `Blocked: Limit price deviates ${devPct.toFixed(2)}% from reference price (max ${policy.maxLimitDeviationPct}%).`,
    });
  }

  // 8. 30-Day Wash-Sale Guard (BUY only)
  if (policy.enforceWashSaleGuard && order.side === "BUY") {
    const recent = new Set((order.recentLossSaleTickers30d ?? []).map((t) => t.toUpperCase()));
    const washOk = !recent.has(sym);
    checks.push({
      rule: "30-Day Wash-Sale Guard",
      passed: washOk,
      detail: washOk
        ? `No loss sale recorded for ${sym} within the last 30 days.`
        : `Blocked: ${sym} was sold at a loss within the last 30 days (IRS wash-sale risk).`,
    });
  }

  // 9. Halal Pre-Trade Gate
  if (policy.halalModeEnabled) {
    const gate = checkHalalTradeGate({
      ticker: sym,
      side: order.side,
      assetClass: order.assetClass,
      standard: policy.shariahStandard,
      fundamentals: order.shariahFundamentals,
    });
    checks.push({
      rule: "Halal Pre-Trade Gate",
      passed: gate.allowed,
      detail: gate.reason,
    });
  }

  const blockingReasons = checks.filter((c) => !c.passed).map((c) => `${c.rule}: ${c.detail}`);
  return {
    approved: blockingReasons.length === 0,
    checks,
    blockingReasons,
  };
}
