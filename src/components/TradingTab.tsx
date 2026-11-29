import { useEffect, useMemo, useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  XCircle,
} from "lucide-react";
import {
  AlpacaClient,
  getSessionAlpacaCreds,
  type AlpacaAccountSummary,
  type AlpacaCredentials,
} from "@/lib/broker/alpacaClient";
import { AlpacaConnectCard } from "@/components/AlpacaConnectCard";
import {
  completeRobinhoodOAuthFromRedirectUrl,
  RobinhoodMcpClient,
  startRobinhoodOAuth,
  type BrokerAccountSummary,
  type DiscoveredMcpTool,
  type OAuthPendingSession,
} from "@/lib/broker/robinhoodMcp";
import {
  createDefaultRiskPolicy,
  type RiskPolicyConfig,
} from "@/lib/broker/riskPolicy";
import {
  getSessionTokenBundle,
  hasPersistedEncryptedVault,
  lockVaultMemory,
  saveEncryptedVault,
  setSessionTokenBundle,
  unlockEncryptedVault,
  wipeTokenVault,
  type RobinhoodTokenBundle,
} from "@/lib/broker/tokenVault";
import {
  appendAuditEntry,
  approveAndExecuteProposal,
  clearPaperTrades,
  exportAuditLogAsJsonl,
  loadActiveWashSales,
  loadAuditLog,
  loadPaperTrades,
  recordWashSaleLoss,
  stageTradeProposal,
  type ExecutionMode,
  type PaperTradePosition,
  type TradeAuditEntry,
  type TradeOrderProposal,
} from "@/lib/broker/tradingEngine";
import { getCatalogAsset } from "@/lib/data/marketCatalog";
import type { ShariahFundamentals, ShariahStandard } from "@/lib/finance/shariah";
import { fmtCurrency } from "@/lib/format";
import type { Holding, PortfolioAnalysis, PortfolioConfig } from "@/types/finance";

export interface StagedTradeDraft {
  ticker: string;
  side: "BUY" | "SELL";
  notionalUsd: number;
  rationale: string;
  source?: TradeOrderProposal["source"];
}

interface TradingTabProps {
  portfolio: PortfolioConfig;
  analysis: PortfolioAnalysis;
  shariahStandard: ShariahStandard;
  fundamentalsByTicker: Record<string, ShariahFundamentals>;
  incomingDraft?: StagedTradeDraft | null;
  onClearIncomingDraft?: () => void;
  onSyncPortfolioHoldings: (holdings: Holding[], cashUsd: number) => void;
}

export function TradingTab({
  portfolio,
  analysis,
  shariahStandard,
  fundamentalsByTicker,
  incomingDraft,
  onClearIncomingDraft,
  onSyncPortfolioHoldings,
}: TradingTabProps) {
  // Active broker selector: Robinhood MCP or Alpaca (Paper / Live)
  const [activeBroker, setActiveBroker] = useState<"robinhood" | "alpaca">("robinhood");
  const [alpacaCreds, setAlpacaCreds] = useState<AlpacaCredentials | null>(() =>
    getSessionAlpacaCreds()
  );
  const [alpacaAccount, setAlpacaAccount] = useState<AlpacaAccountSummary | null>(null);

  // Vault & OAuth state
  const [tokenBundle, setTokenBundle] = useState<RobinhoodTokenBundle | null>(() =>
    getSessionTokenBundle()
  );
  const [hasVault, setHasVault] = useState(() => hasPersistedEncryptedVault());
  const [storageMode, setStorageMode] = useState<"encrypted_vault" | "session_only">(
    "encrypted_vault"
  );
  const [passphrase, setPassphrase] = useState("");
  const [unlockPassphrase, setUnlockPassphrase] = useState("");
  const [pendingOAuth, setPendingOAuth] = useState<OAuthPendingSession | null>(null);
  const [pastedCallbackUrl, setPastedCallbackUrl] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [brokerError, setBrokerError] = useState<string | null>(null);
  const [brokerNotice, setBrokerNotice] = useState<string | null>(null);

  // MCP Discovery & Accounts
  const [tools, setTools] = useState<DiscoveredMcpTool[]>([]);
  const [accounts, setAccounts] = useState<BrokerAccountSummary[]>([]);
  const [syncing, setSyncing] = useState(false);

  // Risk Policy & Execution Mode (Paper Dry-Run by Default!)
  const [mode, setMode] = useState<ExecutionMode>("paper_dry_run");
  const [policy, setPolicy] = useState<RiskPolicyConfig>(() => ({
    ...createDefaultRiskPolicy(),
    shariahStandard,
  }));

  useEffect(() => {
    setPolicy((prev) => ({ ...prev, shariahStandard }));
  }, [shariahStandard]);

  // Order staging form
  const [ticker, setTicker] = useState("HLAL");
  const [side, setSide] = useState<"BUY" | "SELL">("BUY");
  const [assetClass, setAssetClass] = useState<"equity" | "etf">("etf");
  const [orderType, setOrderType] = useState<"limit" | "market">("limit");
  const [notionalUsd, setNotionalUsd] = useState(100);
  const [limitPrice, setLimitPrice] = useState<string>("");
  const [rationale, setRationale] = useState("Core Halal dividend ETF accumulation");

  // HITL Queue, Paper Sandbox, Wash-Sale Tracker & Audit Log
  const [proposals, setProposals] = useState<TradeOrderProposal[]>([]);
  const [auditLog, setAuditLog] = useState<TradeAuditEntry[]>(() => loadAuditLog());
  const [paperTrades, setPaperTrades] = useState<PaperTradePosition[]>(() => loadPaperTrades());
  const [washSales, setWashSales] = useState(() => loadActiveWashSales());
  const [washTickerInput, setWashTickerInput] = useState("");
  const [executingId, setExecutingId] = useState<string | null>(null);

  // Accept incoming draft from ShariahTab or TaxTab
  useEffect(() => {
    if (!incomingDraft) return;
    setTicker(incomingDraft.ticker.toUpperCase());
    setSide(incomingDraft.side);
    setNotionalUsd(Math.max(10, Math.round(incomingDraft.notionalUsd)));
    setRationale(incomingDraft.rationale);
    setAssetClass(
      ["HLAL", "SPUS", "UMMA", "SPSK", "VTI", "VOO", "SPY", "QQQ"].includes(
        incomingDraft.ticker.toUpperCase()
      )
        ? "etf"
        : "equity"
    );
    onClearIncomingDraft?.();
  }, [incomingDraft, onClearIncomingDraft]);

  const mcpClient = useMemo(
    () => (tokenBundle?.accessToken ? new RobinhoodMcpClient(tokenBundle.accessToken) : null),
    [tokenBundle]
  );

  const alpacaClient = useMemo(
    () => (alpacaCreds ? new AlpacaClient(alpacaCreds) : null),
    [alpacaCreds]
  );

  const agenticAccount = useMemo(
    () => accounts.find((a) => a.agenticAllowed) ?? null,
    [accounts]
  );

  const dailyExecutedNotionalUsd = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return proposals
      .filter(
        (p) =>
          (p.status === "EXECUTED_PAPER" || p.status === "EXECUTED_LIVE") &&
          p.createdAt.startsWith(today)
      )
      .reduce((s, p) => s + p.notionalUsd, 0);
  }, [proposals]);

  const handleStartOAuth = async () => {
    setConnecting(true);
    setBrokerError(null);
    setBrokerNotice(null);
    try {
      const pending = await startRobinhoodOAuth();
      setPendingOAuth(pending);
      setBrokerNotice(
        "Step 1 complete! Click 'Open Robinhood Login', sign in, then paste the redirected http://localhost:3001/... URL below."
      );
    } catch (e) {
      setBrokerError(e instanceof Error ? e.message : "Failed to start Robinhood OAuth.");
    } finally {
      setConnecting(false);
    }
  };

  const handleCompleteOAuth = async () => {
    if (!pendingOAuth) return;
    if (storageMode === "encrypted_vault" && passphrase.length < 6) {
      setBrokerError("Enter a local vault passphrase (at least 6 characters) or switch to Session-Only mode.");
      return;
    }
    setConnecting(true);
    setBrokerError(null);
    try {
      const bundle = await completeRobinhoodOAuthFromRedirectUrl(pastedCallbackUrl, pendingOAuth);
      if (storageMode === "encrypted_vault") {
        await saveEncryptedVault(bundle, passphrase);
        setHasVault(true);
      } else {
        setSessionTokenBundle(bundle);
      }
      setTokenBundle(bundle);
      setPendingOAuth(null);
      setPastedCallbackUrl("");
      setPassphrase("");
      setBrokerNotice(
        storageMode === "encrypted_vault"
          ? "Robinhood connected & encrypted in your local browser vault (AES-GCM 256) ✓"
          : "Robinhood connected in Session-Only memory mode (clears when tab closes) ✓"
      );
    } catch (e) {
      setBrokerError(e instanceof Error ? e.message : "Failed to complete Robinhood OAuth.");
    } finally {
      setConnecting(false);
    }
  };

  const handleUnlockVault = async () => {
    setBrokerError(null);
    try {
      const bundle = await unlockEncryptedVault(unlockPassphrase);
      setTokenBundle(bundle);
      setUnlockPassphrase("");
      setBrokerNotice("Local Robinhood vault unlocked ✓");
    } catch (e) {
      setBrokerError(e instanceof Error ? e.message : "Failed to unlock vault.");
    }
  };

  const handleSyncRobinhood = async () => {
    if (!mcpClient) return;
    setSyncing(true);
    setBrokerError(null);
    try {
      const discovered = await mcpClient.listTools();
      setTools(discovered);
      const syncRes = await mcpClient.syncPortfolio();
      setAccounts(syncRes.accounts);
      if (syncRes.holdings.length > 0) {
        onSyncPortfolioHoldings(syncRes.holdings, syncRes.totalCashUsd);
      }
      setBrokerNotice(
        `Synced ${syncRes.holdings.length} holdings (${fmtCurrency(syncRes.totalEquityUsd)} equity + ${fmtCurrency(syncRes.totalCashUsd)} cash) · Discovered ${discovered.length} MCP tools ✓`
      );
    } catch (e) {
      setBrokerError(e instanceof Error ? e.message : "Robinhood MCP sync failed.");
    } finally {
      setSyncing(false);
    }
  };

  const handleStageProposal = () => {
    const sym = ticker.trim().toUpperCase();
    if (!sym) return;
    const existingHolding = portfolio.holdings.find((h) => h.ticker.toUpperCase() === sym);
    const existingPosUsd = existingHolding
      ? existingHolding.shares * (existingHolding.currentPrice ?? existingHolding.costBasisPerShare)
      : 0;
    const refPx = existingHolding?.currentPrice ?? null;
    const parsedLimit = limitPrice.trim() ? Number(limitPrice) : null;

    const proposal = stageTradeProposal({
      policy,
      mode,
      ticker: sym,
      side,
      assetClass,
      orderType,
      notionalUsd,
      limitPrice: parsedLimit && parsedLimit > 0 ? parsedLimit : null,
      referencePrice: refPx,
      rationale: rationale.trim() || "Manual HITL proposal",
      source: "manual",
      targetAccountAgenticAllowed:
        mode === "paper_dry_run" ||
        (activeBroker === "alpaca" && Boolean(alpacaCreds)) ||
        Boolean(agenticAccount),
      portfolioTotalUsd: analysis.metrics.totalValue || 10_000,
      existingPositionUsd: existingPosUsd,
      dailyExecutedNotionalUsd,
      recentLossSaleTickers30d: washSales.map((w) => w.ticker),
      shariahFundamentals: fundamentalsByTicker[sym] ?? null,
    });

    setProposals((prev) => [proposal, ...prev]);
    setAuditLog(loadAuditLog());
  };

  const handleApproveProposal = async (proposal: TradeOrderProposal) => {
    setExecutingId(proposal.id);
    setBrokerError(null);
    try {
      const existingHolding = portfolio.holdings.find(
        (h) => h.ticker.toUpperCase() === proposal.ticker
      );
      const existingPosUsd = existingHolding
        ? existingHolding.shares * (existingHolding.currentPrice ?? existingHolding.costBasisPerShare)
        : 0;
      const updated = await approveAndExecuteProposal({
        proposal,
        policy,
        mode,
        broker: activeBroker,
        agenticAccountNumber: agenticAccount?.accountNumber ?? null,
        mcpClient,
        alpacaClient,
        alpacaEnv: alpacaCreds?.env ?? "paper",
        portfolioTotalUsd: analysis.metrics.totalValue || 10_000,
        existingPositionUsd: existingPosUsd,
        dailyExecutedNotionalUsd,
      });
      setProposals((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setAuditLog(loadAuditLog());
      setPaperTrades(loadPaperTrades());
    } catch (e) {
      setBrokerError(e instanceof Error ? e.message : "Failed to execute proposal.");
    } finally {
      setExecutingId(null);
    }
  };

  const handleRejectProposal = (proposal: TradeOrderProposal) => {
    setProposals((prev) =>
      prev.map((p) =>
        p.id === proposal.id
          ? { ...p, status: "REJECTED", executionNote: "Rejected by user." }
          : p
      )
    );
    const nextLog = appendAuditEntry({
      timestamp: new Date().toISOString(),
      event: "PROPOSAL_REJECTED",
      proposalId: proposal.id,
      ticker: proposal.ticker,
      side: proposal.side,
      notionalUsd: proposal.notionalUsd,
      mode,
      detail: `User rejected ${proposal.side} ${proposal.ticker}`,
    });
    setAuditLog(nextLog);
  };

  const handleToggleKillSwitch = () => {
    const next = !policy.killSwitchEngaged;
    setPolicy((prev) => ({ ...prev, killSwitchEngaged: next }));
    setAuditLog(
      appendAuditEntry({
        timestamp: new Date().toISOString(),
        event: "KILL_SWITCH_TOGGLED",
        mode,
        detail: next ? "Emergency Kill Switch ENGAGED" : "Emergency Kill Switch disengaged",
      })
    );
  };

  const handleSwitchMode = (nextMode: ExecutionMode) => {
    if (nextMode === "live_confirm") {
      const ok = window.confirm(
        "Switch to LIVE CONFIRM mode? Orders will still require your explicit per-order approval and target ONLY your dedicated Robinhood Agentic Trading Account."
      );
      if (!ok) return;
    }
    setMode(nextMode);
    setAuditLog(
      appendAuditEntry({
        timestamp: new Date().toISOString(),
        event: "MODE_CHANGED",
        mode: nextMode,
        detail: `Execution mode changed to ${nextMode}`,
      })
    );
  };

  const handleDownloadAudit = () => {
    const blob = new Blob([exportAuditLogAsJsonl(auditLog)], {
      type: "application/x-ndjson",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `invest-advisor-trade-audit-${new Date().toISOString().slice(0, 10)}.jsonl`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const tierCounts = useMemo(() => {
    const counts = { READ_ONLY: 0, PREVIEW_ONLY: 0, EXECUTION: 0 };
    for (const t of tools) counts[t.tier]++;
    return counts;
  }, [tools]);

  return (
    <div className="space-y-5">
      {/* Top Safety Banner & Execution Mode */}
      <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900/95 to-slate-950 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-400" />
              <h2 className="text-base font-bold text-white">
                Agentic Trading — Robinhood MCP &amp; Alpaca (Browser-Encrypted Vault)
              </h2>
            </div>
            <div className="mt-2 inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveBroker("robinhood")}
                className={`rounded-md px-3 py-1 font-semibold transition ${
                  activeBroker === "robinhood"
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Robinhood MCP
              </button>
              <button
                type="button"
                onClick={() => setActiveBroker("alpaca")}
                className={`rounded-md px-3 py-1 font-semibold transition ${
                  activeBroker === "alpaca"
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Alpaca (Free Paper / Live)
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Stateless Cloudflare CORS relay — zero tokens stored on any server. WebLLM can never execute orders; every trade requires Risk Policy + Halal Pre-Trade Gate + your explicit Approve click.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => handleSwitchMode("paper_dry_run")}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  mode === "paper_dry_run"
                    ? "bg-sky-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Paper Dry-Run
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode("live_confirm")}
                className={`rounded-md px-2.5 py-1 font-semibold ${
                  mode === "live_confirm"
                    ? "bg-amber-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                Live Confirm
              </button>
            </div>

            <button
              type="button"
              onClick={handleToggleKillSwitch}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                policy.killSwitchEngaged
                  ? "bg-rose-600 text-white shadow-lg shadow-rose-950/60"
                  : "border border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
              }`}
            >
              <AlertOctagon className="h-3.5 w-3.5" />
              {policy.killSwitchEngaged ? "KILL SWITCH ACTIVE" : "Kill Switch"}
            </button>
          </div>
        </div>

        {brokerNotice && (
          <p className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
            {brokerNotice}
          </p>
        )}
        {brokerError && (
          <p className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-200">
            {brokerError}
          </p>
        )}
      </div>

      {/* Broker Connection Card (Alpaca or Robinhood MCP) */}
      {activeBroker === "alpaca" ? (
        <AlpacaConnectCard
          creds={alpacaCreds}
          onChangeCreds={setAlpacaCreds}
          account={alpacaAccount}
          onChangeAccount={setAlpacaAccount}
          onSyncHoldings={onSyncPortfolioHoldings}
          onNotice={setBrokerNotice}
          onError={setBrokerError}
        />
      ) : (
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {tokenBundle ? (
              <Unlock className="h-4 w-4 text-emerald-400" />
            ) : (
              <Lock className="h-4 w-4 text-slate-400" />
            )}
            <h3 className="text-sm font-semibold text-white">
              1. Robinhood MCP Connection &amp; On-Device Token Vault
            </h3>
          </div>
          {tokenBundle && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSyncRobinhood}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                {syncing ? "Syncing..." : "Sync Portfolio & Tools"}
              </button>
              <button
                type="button"
                onClick={() => {
                  lockVaultMemory();
                  setTokenBundle(null);
                  setBrokerNotice("Vault locked in memory.");
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
              >
                Lock
              </button>
              <button
                type="button"
                onClick={() => {
                  wipeTokenVault();
                  setTokenBundle(null);
                  setHasVault(false);
                  setAccounts([]);
                  setTools([]);
                  setBrokerNotice("Disconnected & wiped local token vault ✓");
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" /> Wipe Vault
              </button>
            </div>
          )}
        </div>

        {!tokenBundle && hasVault && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
            <KeyRound className="h-4 w-4 text-emerald-400" />
            <input
              type="password"
              value={unlockPassphrase}
              onChange={(e) => setUnlockPassphrase(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleUnlockVault()}
              placeholder="Enter local vault passphrase to unlock..."
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={handleUnlockVault}
              className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Unlock Vault
            </button>
          </div>
        )}

        {!tokenBundle && (
          <div className="mt-3 space-y-3">
            {/* Beginner-Friendly Step-by-Step Walkthrough */}
            <details
              open
              className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-3.5 text-xs text-slate-200"
            >
              <summary className="cursor-pointer font-semibold text-sky-300">
                📖 First Time? Step-by-Step Robinhood Sync Setup (2 Minutes)
              </summary>
              <ol className="mt-2.5 list-decimal space-y-1.5 pl-4 leading-relaxed text-slate-300">
                <li>
                  <strong>Syncing is 100% Read-Only &amp; Safe:</strong> Connecting lets InvestAdvisor
                  read your stock positions for Shariah screening and portfolio math. It{" "}
                  <strong>cannot</strong> move money or place trades unless you later switch to{" "}
                  <em>Live Confirm</em> and explicitly approve each order.
                </li>
                <li>
                  <strong>Choose How to Save Your Session:</strong> Pick{" "}
                  <em>Encrypted Browser Vault</em> (creates a <strong>new</strong> local passphrase
                  just for this browser — <strong>do NOT</strong> reuse your Robinhood password) or{" "}
                  <em>Session-Only Memory</em> (auto-disconnects when you close the tab).
                </li>
                <li>
                  <strong>Sign In on Robinhood:</strong> Click{" "}
                  <em>Connect Robinhood Account</em> → <em>Open Robinhood Login</em>. Approve the
                  connection in Robinhood.
                </li>
                <li>
                  <strong>Don&apos;t Panic at the &ldquo;Site Can&apos;t Be Reached&rdquo; Page!</strong>{" "}
                  Robinhood redirects you to <code>http://localhost:3001/...?code=...</code>, which
                  will show a browser error page on phones or Cloudflare.{" "}
                  <strong className="text-amber-300">This is completely normal!</strong> Simply tap
                  the browser&apos;s address bar, <strong>Copy the entire URL</strong>, switch back
                  to this tab, and paste it below.
                </li>
                <li>
                  <strong>Click &ldquo;Sync Portfolio &amp; Tools&rdquo;:</strong> Your holdings
                  import directly into your private browser storage. <em>(Optional: If you ever want
                  to place real trades here later, enable the dedicated &ldquo;Agentic Trading
                  Account&rdquo; inside the Robinhood mobile app first.)</em>
                </li>
              </ol>
            </details>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={storageMode === "encrypted_vault"}
                  onChange={() => setStorageMode("encrypted_vault")}
                />
                Encrypted Browser Vault (AES-GCM + New Local Passphrase)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={storageMode === "session_only"}
                  onChange={() => setStorageMode("session_only")}
                />
                Session-Only Memory (clears when tab closes)
              </label>
            </div>

            {!pendingOAuth ? (
              <button
                type="button"
                onClick={handleStartOAuth}
                disabled={connecting}
                className="rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                {connecting ? "Discovering Robinhood OAuth..." : "Connect Robinhood Account (OAuth 2.1 + PKCE)"}
              </button>
            ) : (
              <div className="space-y-2.5 rounded-lg border border-sky-500/30 bg-sky-950/20 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={pendingOAuth.authorizationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 font-semibold text-white hover:bg-sky-500"
                  >
                    Step 1: Open Robinhood Login <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                  <strong>Expected Behavior:</strong> After you log in on Robinhood, the new tab will
                  land on a blank / <em>&ldquo;This site can&apos;t be reached&rdquo;</em> page at{" "}
                  <code>http://localhost:3001/...?code=...</code>. On your phone or computer, tap the
                  address bar, <strong>Copy that full URL</strong>, return here, and paste it in Step 2 below.
                </div>
                <label className="block text-[11px] font-medium text-slate-300">
                  Step 2: Paste the Full Redirected URL
                  <input
                    value={pastedCallbackUrl}
                    onChange={(e) => setPastedCallbackUrl(e.target.value)}
                    placeholder="http://localhost:3001/api/broker/robinhood/auth/callback?code=...&state=..."
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                  />
                </label>
                {storageMode === "encrypted_vault" && (
                  <label className="block text-[11px] font-medium text-slate-300">
                    Step 3: Create a NEW Local Vault Passphrase (min 6 chars — do NOT use your Robinhood password)
                    <input
                      type="password"
                      value={passphrase}
                      onChange={(e) => setPassphrase(e.target.value)}
                      placeholder="e.g. a new memorable passphrase just to lock this browser"
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
                    />
                  </label>
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleCompleteOAuth}
                    disabled={connecting || !pastedCallbackUrl.trim()}
                    className="rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {connecting ? "Completing..." : "Complete Connection"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingOAuth(null)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300"
                  >
                    Cancel / Restart
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {(accounts.length > 0 || tools.length > 0) && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
              <p className="font-semibold text-white">Connected Accounts ({accounts.length})</p>
              <ul className="mt-1.5 space-y-1 text-slate-300">
                {accounts.map((a) => (
                  <li key={a.accountNumber} className="flex items-center justify-between">
                    <span>
                      {a.accountType.toUpperCase()} (••{a.accountNumber.slice(-4)})
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        a.agenticAllowed
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {a.agenticAllowed ? "Agentic Enabled" : "Read-Only"} · Cash {fmtCurrency(a.cashUsd)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
              <p className="font-semibold text-white">
                Discovered MCP Tools ({tools.length} · Default-Deny Classifier)
              </p>
              <p className="mt-1.5 text-slate-300">
                Tier 0 Read-Only: <strong className="text-emerald-400">{tierCounts.READ_ONLY}</strong> · Tier 1 Preview:{" "}
                <strong className="text-sky-400">{tierCounts.PREVIEW_ONLY}</strong> · Tier 2 Execution (HITL Only):{" "}
                <strong className="text-amber-300">{tierCounts.EXECUTION}</strong>
              </p>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Stage Trade Proposal + Risk Policy Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Stage Proposal Form */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-white">
            2. Stage Order Proposal (Passes Risk Policy + Halal Gate)
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="text-xs text-slate-300">
              Ticker
              <input
                value={ticker}
                onChange={(e) => setTicker(e.target.value.toUpperCase())}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm font-bold text-white"
              />
            </label>
            <label className="text-xs text-slate-300">
              Side
              <select
                value={side}
                onChange={(e) => setSide(e.target.value as "BUY" | "SELL")}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
              >
                <option value="BUY">BUY</option>
                <option value="SELL">SELL (Always allowed by Halal Gate)</option>
              </select>
            </label>
            <label className="text-xs text-slate-300">
              Notional Amount ($)
              <input
                type="number"
                min={1}
                value={notionalUsd}
                onChange={(e) => setNotionalUsd(Math.max(1, Number(e.target.value) || 1))}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
              />
            </label>
            <label className="text-xs text-slate-300">
              Order Type
              <select
                value={orderType}
                onChange={(e) => setOrderType(e.target.value as "limit" | "market")}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
              >
                <option value="limit">Limit (Recommended)</option>
                <option value="market">Market</option>
              </select>
            </label>
            {orderType === "limit" && (
              <label className="text-xs text-slate-300">
                Limit Price (Optional $)
                <input
                  type="number"
                  step="0.01"
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  placeholder="e.g. 56.50"
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
                />
              </label>
            )}
            <label className="text-xs text-slate-300">
              Asset Class
              <select
                value={assetClass}
                onChange={(e) => setAssetClass(e.target.value as "equity" | "etf")}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-sm text-white"
              >
                <option value="etf">ETF</option>
                <option value="equity">Equity</option>
              </select>
            </label>
          </div>
          <label className="mt-3 block text-xs text-slate-300">
            Rationale
            <input
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            />
          </label>
          <button
            type="button"
            onClick={handleStageProposal}
            className="mt-3 w-full rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Stage {side} {ticker || "..."} Proposal ({mode === "paper_dry_run" ? "Paper Dry-Run" : "Live Confirm"})
          </button>
        </div>

        {/* Deterministic Risk Policy Card */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Deterministic Risk Policy &amp; Halal Gate
            </h3>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <input
                type="checkbox"
                checked={policy.halalModeEnabled}
                onChange={(e) =>
                  setPolicy((prev) => ({ ...prev, halalModeEnabled: e.target.checked }))
                }
                className="h-4 w-4 accent-emerald-500"
              />
              Halal Pre-Trade Gate ({policy.shariahStandard})
            </label>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
            <label className="text-slate-300">
              Max Per-Order ($)
              <input
                type="number"
                value={policy.maxOrderNotionalUsd}
                onChange={(e) =>
                  setPolicy((prev) => ({
                    ...prev,
                    maxOrderNotionalUsd: Math.max(10, Number(e.target.value) || 500),
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="text-slate-300">
              Max Daily ($)
              <input
                type="number"
                value={policy.maxDailyNotionalUsd}
                onChange={(e) =>
                  setPolicy((prev) => ({
                    ...prev,
                    maxDailyNotionalUsd: Math.max(10, Number(e.target.value) || 1500),
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="text-slate-300">
              Max Position Weight (%)
              <input
                type="number"
                value={policy.maxPositionConcentrationPct}
                onChange={(e) =>
                  setPolicy((prev) => ({
                    ...prev,
                    maxPositionConcentrationPct: Math.min(Math.max(Number(e.target.value) || 25, 5), 100),
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
              />
            </label>
            <label className="text-slate-300">
              Max Limit Deviation (%)
              <input
                type="number"
                value={policy.maxLimitDeviationPct}
                onChange={(e) =>
                  setPolicy((prev) => ({
                    ...prev,
                    maxLimitDeviationPct: Math.min(Math.max(Number(e.target.value) || 5, 1), 25),
                  }))
                }
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-white"
              />
            </label>
          </div>
          <p className="mt-3 text-[11px] text-slate-400">
            Daily Executed Today: <strong className="text-white">{fmtCurrency(dailyExecutedNotionalUsd)}</strong> /{" "}
            {fmtCurrency(policy.maxDailyNotionalUsd)} · Options &amp; margin are always blocked.
          </p>
        </div>
      </div>

      {/* HITL Proposal Queue */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <h3 className="text-sm font-semibold text-white">
          3. Human-in-the-Loop (HITL) Order Proposal Queue ({proposals.length})
        </h3>
        {proposals.length === 0 ? (
          <p className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
            No proposals staged yet. Stage a manual order above, or click &ldquo;Stage BUY/SELL&rdquo; from the Shariah or Tax tab.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {proposals.map((p) => (
              <div
                key={p.id}
                className={`rounded-xl border p-4 text-xs ${
                  p.status === "BLOCKED"
                    ? "border-rose-500/40 bg-rose-950/15"
                    : p.status === "EXECUTED_LIVE" || p.status === "EXECUTED_PAPER"
                    ? "border-emerald-500/40 bg-emerald-950/15"
                    : "border-slate-800 bg-slate-950/70"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white">
                        {p.side} {p.ticker} · {fmtCurrency(p.notionalUsd)}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-200">
                        {p.orderType.toUpperCase()}
                        {p.limitPrice ? ` @ $${p.limitPrice}` : ""}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          p.status === "PENDING"
                            ? "bg-sky-500/20 text-sky-300"
                            : p.status === "BLOCKED"
                            ? "bg-rose-500/20 text-rose-300"
                            : p.status === "REJECTED" || p.status === "EXPIRED"
                            ? "bg-slate-700 text-slate-300"
                            : "bg-emerald-500/20 text-emerald-300"
                        }`}
                      >
                        {p.status}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-300">{p.rationale}</p>
                    {p.executionNote && (
                      <p className="mt-1 font-medium text-emerald-300">{p.executionNote}</p>
                    )}
                  </div>

                  {p.status === "PENDING" && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleApproveProposal(p)}
                        disabled={executingId === p.id}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {executingId === p.id
                          ? "Executing..."
                          : mode === "paper_dry_run"
                          ? "Approve (Paper)"
                          : "Approve LIVE"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRejectProposal(p)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:text-rose-300"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Reject
                      </button>
                    </div>
                  )}
                </div>

                {/* Guardrail breakdown */}
                {p.evaluation.blockingReasons.length > 0 && (
                  <div className="mt-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-[11px] text-rose-200">
                    <strong className="inline-flex items-center gap-1">
                      <ShieldAlert className="h-3.5 w-3.5" /> Blocked by Guardrails:
                    </strong>
                    <ul className="mt-1 list-disc pl-4">
                      {p.evaluation.blockingReasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Paper-Trade P&L Sandbox & 30-Day Wash-Sale Countdown */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">
              Live Paper-Trade P&amp;L Sandbox ({paperTrades.length})
            </h3>
            {paperTrades.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearPaperTrades();
                  setPaperTrades([]);
                }}
                className="text-[11px] text-slate-400 hover:text-rose-300"
              >
                Reset Sandbox
              </button>
            )}
          </div>
          {paperTrades.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400">
              Approve any order in <strong>Paper Dry-Run</strong> mode to track simulated P&amp;L here without risking real money.
            </p>
          ) : (
            <div className="mt-3 space-y-2 text-xs">
              {paperTrades.slice(0, 8).map((pt) => {
                const liveH = portfolio.holdings.find((h) => h.ticker.toUpperCase() === pt.ticker);
                const curPx = liveH?.currentPrice ?? getCatalogAsset(pt.ticker).price;
                const pnl =
                  pt.side === "BUY"
                    ? (curPx - pt.entryPrice) * pt.shares
                    : (pt.entryPrice - curPx) * pt.shares;
                return (
                  <div
                    key={pt.id}
                    className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
                  >
                    <div>
                      <strong className="text-white">
                        {pt.side} {pt.ticker}
                      </strong>{" "}
                      <span className="text-slate-400">
                        ({pt.shares} sh @ ${pt.entryPrice} → ${curPx.toFixed(2)})
                      </span>
                    </div>
                    <span
                      className={`font-semibold ${
                        pnl >= 0 ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {pnl >= 0 ? "+" : ""}
                      {fmtCurrency(pnl)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
          <h3 className="text-sm font-semibold text-white">
            30-Day Wash-Sale Countdown Tracker ({washSales.length} Active)
          </h3>
          <p className="mt-1 text-xs text-slate-400">
            Track loss-harvested tickers here — the Risk Policy automatically blocks accidental re-buys until the 30-day IRS window expires.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              value={washTickerInput}
              onChange={(e) => setWashTickerInput(e.target.value.toUpperCase())}
              placeholder="Ticker sold at a loss (e.g. VTI)"
              className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={() => {
                if (!washTickerInput.trim()) return;
                setWashSales(recordWashSaleLoss(washTickerInput));
                setWashTickerInput("");
              }}
              className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500"
            >
              Start 30d Timer
            </button>
          </div>
          {washSales.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {washSales.map((w) => (
                <span
                  key={w.ticker}
                  className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-200"
                >
                  <strong>{w.ticker}</strong> · {w.daysRemaining}d left
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Immutable Local Audit Log */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-white">
            4. Local Immutable Trade Audit Log ({auditLog.length} entries)
          </h3>
          <button
            type="button"
            onClick={handleDownloadAudit}
            disabled={auditLog.length === 0}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:text-white disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" /> Export JSONL
          </button>
        </div>
        {auditLog.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">No audit events recorded yet.</p>
        ) : (
          <div className="mt-3 max-h-56 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 font-mono text-[11px] text-slate-300">
            {auditLog.slice(0, 30).map((e, i) => (
              <div key={`${e.timestamp}-${i}`} className="border-b border-slate-800/60 py-1">
                <span className="text-slate-500">{e.timestamp.slice(0, 19).replace("T", " ")}</span>{" "}
                <strong className="text-emerald-400">[{e.event}]</strong>{" "}
                <span className="text-sky-300">({e.mode})</span> {e.detail}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
