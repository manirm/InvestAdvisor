import { useState } from "react";
import {
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  Trash2,
  Unlock,
} from "lucide-react";
import {
  AlpacaClient,
  hasPersistedAlpacaVault,
  lockAlpacaVaultMemory,
  saveEncryptedAlpacaVault,
  setSessionAlpacaCreds,
  unlockEncryptedAlpacaVault,
  wipeAlpacaVault,
  type AlpacaAccountSummary,
  type AlpacaCredentials,
  type AlpacaEnv,
} from "@/lib/broker/alpacaClient";
import { fmtCurrency } from "@/lib/format";
import type { Holding } from "@/types/finance";

interface AlpacaConnectCardProps {
  creds: AlpacaCredentials | null;
  onChangeCreds: (next: AlpacaCredentials | null) => void;
  account: AlpacaAccountSummary | null;
  onChangeAccount: (next: AlpacaAccountSummary | null) => void;
  onSyncHoldings: (holdings: Holding[], cashUsd: number) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string | null) => void;
}

export function AlpacaConnectCard({
  creds,
  onChangeCreds,
  account,
  onChangeAccount,
  onSyncHoldings,
  onNotice,
  onError,
}: AlpacaConnectCardProps) {
  const [hasVault, setHasVault] = useState(() => hasPersistedAlpacaVault());
  const [env, setEnv] = useState<AlpacaEnv>("paper");
  const [apiKeyId, setApiKeyId] = useState("");
  const [apiSecretKey, setApiSecretKey] = useState("");
  const [storageMode, setStorageMode] = useState<"encrypted_vault" | "session_only">(
    "encrypted_vault"
  );
  const [passphrase, setPassphrase] = useState("");
  const [unlockPassphrase, setUnlockPassphrase] = useState("");
  const [busy, setBusy] = useState(false);

  const handleConnect = async () => {
    const key = apiKeyId.trim();
    const secret = apiSecretKey.trim();
    if (!key || !secret) {
      onError("Enter both your Alpaca API Key ID and Secret Key.");
      return;
    }
    if (storageMode === "encrypted_vault" && passphrase.length < 6) {
      onError("Create a local vault passphrase (at least 6 characters) or choose Session-Only.");
      return;
    }
    if (env === "live") {
      const ok = window.confirm(
        "You selected Alpaca LIVE Trading (real money). Orders will still require Risk Policy + Halal Gate + manual Approve. Continue?"
      );
      if (!ok) return;
    }

    setBusy(true);
    onError(null);
    try {
      const nextCreds: AlpacaCredentials = {
        apiKeyId: key,
        apiSecretKey: secret,
        env,
        savedAt: new Date().toISOString(),
      };
      // Verify credentials immediately against Alpaca /v2/account
      const client = new AlpacaClient(nextCreds);
      const acct = await client.getAccount();

      if (storageMode === "encrypted_vault") {
        await saveEncryptedAlpacaVault(nextCreds, passphrase);
        setHasVault(true);
      } else {
        setSessionAlpacaCreds(nextCreds);
      }
      onChangeCreds(nextCreds);
      onChangeAccount(acct);
      setApiKeyId("");
      setApiSecretKey("");
      setPassphrase("");
      onNotice(
        `Connected to Alpaca ${env.toUpperCase()} (${fmtCurrency(acct.equityUsd)} equity · ${fmtCurrency(acct.cashUsd)} cash) ✓`
      );
    } catch (e) {
      onError(
        e instanceof Error
          ? e.message
          : "Could not verify Alpaca API keys. Check that Paper vs. Live matches your key."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async () => {
    onError(null);
    try {
      const unlocked = await unlockEncryptedAlpacaVault(unlockPassphrase);
      onChangeCreds(unlocked);
      setUnlockPassphrase("");
      onNotice(`Unlocked local Alpaca ${unlocked.env.toUpperCase()} vault ✓`);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Failed to unlock Alpaca vault.");
    }
  };

  const handleSync = async () => {
    if (!creds) return;
    setBusy(true);
    onError(null);
    try {
      const client = new AlpacaClient(creds);
      const res = await client.syncPortfolio();
      onChangeAccount(res.account);
      if (res.holdings.length > 0) {
        onSyncHoldings(res.holdings, res.account.cashUsd);
      }
      onNotice(
        `Synced Alpaca ${res.account.env.toUpperCase()}: ${res.holdings.length} open positions · Equity ${fmtCurrency(res.account.equityUsd)} · Cash ${fmtCurrency(res.account.cashUsd)} ✓`
      );
    } catch (e) {
      onError(e instanceof Error ? e.message : "Alpaca sync failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {creds ? (
            <Unlock className="h-4 w-4 text-emerald-400" />
          ) : (
            <Lock className="h-4 w-4 text-slate-400" />
          )}
          <h3 className="text-sm font-semibold text-white">
            1. Alpaca Trading Connection (Free Paper Trading + Optional Live)
          </h3>
        </div>

        {creds && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSync}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
              {busy ? "Syncing..." : "Sync Alpaca Portfolio"}
            </button>
            <button
              type="button"
              onClick={() => {
                lockAlpacaVaultMemory();
                onChangeCreds(null);
                onNotice("Alpaca vault locked in memory.");
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              Lock
            </button>
            <button
              type="button"
              onClick={() => {
                wipeAlpacaVault();
                onChangeCreds(null);
                onChangeAccount(null);
                setHasVault(false);
                onNotice("Disconnected & wiped local Alpaca vault ✓");
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" /> Wipe Vault
            </button>
          </div>
        )}
      </div>

      {!creds && hasVault && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
          <KeyRound className="h-4 w-4 text-emerald-400" />
          <input
            type="password"
            value={unlockPassphrase}
            onChange={(e) => setUnlockPassphrase(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleUnlock()}
            placeholder="Enter local Alpaca vault passphrase to unlock..."
            className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
          />
          <button
            type="button"
            onClick={handleUnlock}
            className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Unlock Vault
          </button>
        </div>
      )}

      {!creds && (
        <div className="mt-3 space-y-3">
          {/* Foolproof 60-Second Setup Guide */}
          <details
            open
            className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3.5 text-xs text-slate-200"
          >
            <summary className="cursor-pointer font-semibold text-emerald-300">
              📖 Foolproof 60-Second Alpaca Free Paper Trading Setup (No Bank / No SSN Needed)
            </summary>
            <ol className="mt-2.5 list-decimal space-y-1.5 pl-4 leading-relaxed text-slate-300">
              <li>
                <strong>Create a Free Paper Account:</strong> Open{" "}
                <a
                  href="https://app.alpaca.markets/signup"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 font-semibold text-sky-300 underline"
                >
                  app.alpaca.markets/signup <ExternalLink className="h-3 w-3" />
                </a>{" "}
                with your email (starts with <strong>$100,000 virtual paper funds</strong> — zero real money, no SSN required for Paper Trading).
              </li>
              <li>
                <strong>Switch to Paper Mode in Alpaca:</strong> In the top-left of the Alpaca dashboard, confirm the dropdown says <strong>Paper</strong> (not Live).
              </li>
              <li>
                <strong>Generate API Keys:</strong> Click <strong>API Keys</strong> on the right panel → click <strong>Generate New Key</strong>.
              </li>
              <li>
                <strong>Copy &amp; Paste Below:</strong> Copy the <strong>API Key ID</strong> (starts with <code>PK...</code> for Paper) and the <strong>Secret Key</strong> (shown once!) into the two boxes below.
              </li>
              <li>
                <strong>Zero Server Storage:</strong> Your keys are encrypted with AES-GCM 256-bit inside <em>your own browser</em> (or kept in session memory only). Cloudflare never stores your keys.
              </li>
            </ol>
          </details>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
            <div className="flex items-center gap-3">
              <strong className="text-slate-200">Account Type:</strong>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={env === "paper"}
                  onChange={() => setEnv("paper")}
                />
                Paper Trading (Recommended · Virtual $)
              </label>
              <label className="inline-flex items-center gap-1.5 text-amber-300">
                <input
                  type="radio"
                  checked={env === "live"}
                  onChange={() => setEnv("live")}
                />
                Live Trading (Real $)
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-slate-300">
              Alpaca API Key ID ({env === "paper" ? "starts with PK..." : "starts with AK..."})
              <input
                value={apiKeyId}
                onChange={(e) => setApiKeyId(e.target.value)}
                placeholder={env === "paper" ? "PKXXXXXXXXXXXXXXXXXX" : "AKXXXXXXXXXXXXXXXXXX"}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
            </label>
            <label className="text-xs text-slate-300">
              Alpaca API Secret Key
              <input
                type="password"
                value={apiSecretKey}
                onChange={(e) => setApiSecretKey(e.target.value)}
                placeholder="Paste Alpaca Secret Key"
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white"
              />
            </label>
          </div>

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

          {storageMode === "encrypted_vault" && (
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Create a NEW local vault passphrase (min 6 chars — do NOT reuse your Alpaca password)"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
            />
          )}

          <button
            type="button"
            onClick={handleConnect}
            disabled={busy || !apiKeyId.trim() || !apiSecretKey.trim()}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {busy ? "Verifying with Alpaca..." : `Connect Alpaca ${env === "paper" ? "Paper" : "Live"} Account`}
          </button>
        </div>
      )}

      {account && (
        <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-950/15 p-3 text-xs text-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong className="text-emerald-300">
                Alpaca {account.env.toUpperCase()} ({account.status})
              </strong>{" "}
              · Acct ••{account.accountNumber.slice(-4)}
            </span>
            <span>
              Equity <strong>{fmtCurrency(account.equityUsd)}</strong> · Cash{" "}
              <strong>{fmtCurrency(account.cashUsd)}</strong> · Buying Power{" "}
              <strong>{fmtCurrency(account.buyingPowerUsd)}</strong>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
