import { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Gauge,
  HeartPulse,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  Users,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchStockIntel, type StockIntelResponse } from "@/lib/market/liveMarket";
import { InfoTip } from "@/components/InfoTip";

interface StockIntelPanelProps {
  ticker: string;
}

const PILLARS = ["Value", "Future", "Past", "Health", "Dividend"] as const;
type PillarName = (typeof PILLARS)[number];

export function StockIntelPanel({ ticker }: StockIntelPanelProps) {
  const [intel, setIntel] = useState<StockIntelResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [activePillar, setActivePillar] = useState<PillarName>("Value");

  const load = async (sym: string, refresh = false) => {
    if (!sym) return;
    setLoading(true);
    try {
      const data = await fetchStockIntel(sym, refresh);
      setIntel(data);
    } catch {
      setIntel(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(ticker, false);
  }, [ticker]);

  if (loading && !intel) {
    return (
      <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs text-slate-400">
        Loading Market Intelligence (5-Pillar Snowflake, Rewards &amp; Risks, Earnings, Put/Call Options, Ownership &amp; Pro Technicals) for {ticker}...
      </div>
    );
  }

  if (!intel) return null;

  const {
    earnings,
    options_sentiment: opt,
    analyst,
    fundamentals: f,
    technicals: t,
    links,
    snowflake,
    rewards = [],
    risks = [],
    financial_health: fh,
    ownership,
    insiders,
  } = intel;

  const fmtNum = (n: number | null | undefined, suffix = "") =>
    n !== null && n !== undefined && Number.isFinite(n) ? `${n}${suffix}` : "—";

  const formatEarningsDateTime = (iso?: string | null) => {
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const dateEt = d.toLocaleDateString("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const timeEt = d.toLocaleTimeString("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
    const timeLocal = d.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    });
    return { dateEt, timeEt, timeLocal };
  };

  const upcomingCallFmt = formatEarningsDateTime(
    earnings.earnings_call_timestamp || earnings.next_earnings_timestamp
  );

  const radarData = snowflake
    ? [
        { pillar: "Value", score: snowflake.value, fullMark: 6 },
        { pillar: "Future", score: snowflake.future, fullMark: 6 },
        { pillar: "Past", score: snowflake.past, fullMark: 6 },
        { pillar: "Health", score: snowflake.health, fullMark: 6 },
        { pillar: "Dividend", score: snowflake.dividend, fullMark: 6 },
      ]
    : [];

  const snowflakeStroke =
    snowflake?.color === "emerald"
      ? "#10b981"
      : snowflake?.color === "rose"
      ? "#f43f5e"
      : "#f59e0b";

  const ownershipData = ownership
    ? [
        { name: "Institutions", value: ownership.institutions_pct ?? 0, color: "#38bdf8" },
        { name: "Insiders", value: ownership.insiders_pct ?? 0, color: "#10b981" },
        { name: "Public / Retail", value: ownership.public_pct ?? 0, color: "#a855f7" },
      ].filter((d) => d.value > 0)
    : [];

  const cashVsDebtMax = Math.max(fh?.total_cash_b ?? 0, fh?.total_debt_b ?? 0, 1);

  return (
    <div className="space-y-4">
      {/* Header & Quick Links */}
      <div className="print-card rounded-xl border border-sky-500/30 bg-gradient-to-br from-sky-950/25 via-slate-900/80 to-slate-950 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <BarChart3 className="h-4 w-4 text-sky-400" />
              Market Intelligence: Snowflake, Earnings, Options, Ownership &amp; Technicals ({intel.ticker})
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Source: {intel.data_source} · Combined StockAnalysis &amp; Simply Wall St-style visual report.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <a
              href={links.sec_8k_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-200 hover:border-sky-500/40"
            >
              SEC 8-K <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={links.sec_10k_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-200 hover:border-sky-500/40"
            >
              SEC 10-K <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={links.earnings_call_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-200 hover:bg-emerald-500/20"
            >
              Earnings Call <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={links.stockanalysis_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-200 hover:border-sky-500/40"
            >
              StockAnalysis <ExternalLink className="h-3 w-3" />
            </a>
            <button
              type="button"
              onClick={() => load(ticker, true)}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-slate-300 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Row 0: Simply Wall St-Style 5-Pillar Snowflake + Rewards/Risks & Balance Sheet Health */}
      {snowflake && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* 5-Pillar Snowflake Radar & Interactive Checks */}
          <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-300">
                <Sparkles className="h-3.5 w-3.5" /> 5-Pillar Visual Snowflake (0–6 per Axis)
                <InfoTip termKey="snowflake" />
              </h4>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  snowflake.color === "emerald"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : snowflake.color === "rose"
                    ? "bg-rose-500/15 text-rose-300"
                    : "bg-amber-500/15 text-amber-300"
                }`}
              >
                Score: {snowflake.total_score} / 30
              </span>
            </div>

            <div className="mt-2 grid grid-cols-1 items-center gap-3 sm:grid-cols-2">
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData} outerRadius="72%">
                    <PolarGrid stroke="#334155" />
                    <PolarAngleAxis dataKey="pillar" tick={{ fill: "#cbd5e1", fontSize: 11 }} />
                    <PolarRadiusAxis domain={[0, 6]} tick={false} axisLine={false} />
                    <Radar
                      name={intel.ticker}
                      dataKey="score"
                      stroke={snowflakeStroke}
                      fill={snowflakeStroke}
                      fillOpacity={0.35}
                      strokeWidth={2}
                    />
                    <Tooltip
                      contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: 11 }}
                      formatter={(val: number) => [`${val} / 6 checks`, "Score"]}
                    />
                  </RadarChart>
                </ResponsiveContainer>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap gap-1">
                  {PILLARS.map((p) => {
                    const sc =
                      p === "Value"
                        ? snowflake.value
                        : p === "Future"
                        ? snowflake.future
                        : p === "Past"
                        ? snowflake.past
                        : p === "Health"
                        ? snowflake.health
                        : snowflake.dividend;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setActivePillar(p)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition ${
                          activePillar === p
                            ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/50"
                            : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {p} {sc}/6
                      </button>
                    );
                  })}
                </div>
                <div className="space-y-1 text-[11px]">
                  {snowflake.checks
                    .filter((c) => c.pillar === activePillar)
                    .map((c) => (
                      <div key={c.label} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-slate-300">
                          {c.passed ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                          )}
                          <span className="truncate">{c.label}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400">
                          {c.detail}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>

          {/* Automated Rewards & Risks + Balance Sheet Health */}
          <div className="print-card space-y-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs">
            <h4 className="flex items-center gap-1.5 font-bold uppercase tracking-wide text-sky-300">
              <HeartPulse className="h-3.5 w-3.5" /> Rewards, Risks &amp; Balance Sheet Health
            </h4>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-950/20 p-2.5">
                <p className="text-[10px] font-bold uppercase text-emerald-300">Key Rewards</p>
                {rewards.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-[11px] text-slate-200">
                    {rewards.map((r, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-emerald-400" />
                        <span>{r}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-400">No standout automated reward triggers.</p>
                )}
              </div>

              <div className="rounded-lg border border-rose-500/20 bg-rose-950/20 p-2.5">
                <p className="text-[10px] font-bold uppercase text-rose-300">Risk Flags</p>
                {risks.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-[11px] text-slate-200">
                    {risks.map((r, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-rose-400" />
                        <span>{r}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-emerald-300/80">No major red flags detected.</p>
                )}
              </div>
            </div>

            {fh && (
              <div className="space-y-2 border-t border-slate-800/80 pt-2.5 text-[11px]">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex justify-between text-slate-400">
                      <span>Total Cash</span>
                      <strong className="font-mono text-emerald-300">
                        {fh.total_cash_b !== null ? `$${fh.total_cash_b}B` : "—"}
                      </strong>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${Math.min(100, ((fh.total_cash_b ?? 0) / cashVsDebtMax) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-slate-400">
                      <span>Total Debt</span>
                      <strong className="font-mono text-rose-300">
                        {fh.total_debt_b !== null ? `$${fh.total_debt_b}B` : "—"}
                      </strong>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-rose-500"
                        style={{ width: `${Math.min(100, ((fh.total_debt_b ?? 0) / cashVsDebtMax) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 sm:grid-cols-4">
                  <div>
                    <span className="text-slate-400">Curr Ratio: </span>
                    <strong className="text-white">{fmtNum(fh.current_ratio, "x")}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Debt/Eq: </span>
                    <strong className="text-white">{fmtNum(fh.debt_to_equity_pct, "%")}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Net Margin: </span>
                    <strong className="text-white">{fmtNum(fh.profit_margin_pct, "%")}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Rev Growth: </span>
                    <strong className="text-emerald-300">{fmtNum(fh.revenue_growth_pct, "%")}</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Row 1: Earnings & Options Sentiment */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Earnings & EPS Surprises */}
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-emerald-300">
              <Calendar className="h-3.5 w-3.5" /> Earnings Call &amp; EPS Surprise History
            </h4>
            {earnings.next_earnings_date ? (
              <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
                {earnings.is_date_estimate === false ? "Confirmed" : "Est."}: {earnings.next_earnings_date}
                {earnings.days_until_earnings !== null && earnings.days_until_earnings >= 0
                  ? ` (${earnings.days_until_earnings}d)`
                  : ""}
              </span>
            ) : (
              <span className="text-[11px] text-slate-500">Next date TBD</span>
            )}
          </div>

          {(upcomingCallFmt || earnings.next_eps_estimate != null || earnings.next_revenue_estimate_b != null) && (
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/20 bg-sky-950/20 px-3 py-2 text-[11px]">
              <div>
                <span className="text-slate-400">
                  {earnings.earnings_call_timestamp ? "Upcoming Call: " : "Upcoming Release: "}
                </span>
                <strong className="text-white">
                  {upcomingCallFmt
                    ? `${upcomingCallFmt.dateEt} · ${upcomingCallFmt.timeEt}`
                    : earnings.next_earnings_date || "TBD"}
                </strong>
                {upcomingCallFmt && upcomingCallFmt.timeLocal !== upcomingCallFmt.timeEt && (
                  <span className="ml-1.5 text-[10px] text-slate-400">
                    ({upcomingCallFmt.timeLocal} local)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                {earnings.next_eps_estimate != null && (
                  <span className="text-slate-300">
                    Est. EPS: <strong className="font-mono text-emerald-300">${earnings.next_eps_estimate}</strong>
                  </span>
                )}
                {earnings.next_revenue_estimate_b != null && (
                  <span className="text-slate-300">
                    Est. Rev: <strong className="font-mono text-sky-300">${earnings.next_revenue_estimate_b}B</strong>
                  </span>
                )}
              </div>
            </div>
          )}

          {earnings.eps_history.length > 0 ? (
            <div className="mt-3 h-40">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={earnings.eps_history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="quarter" tick={{ fill: "#94a3b8", fontSize: 10 }} />
                  <YAxis tick={{ fill: "#94a3b8", fontSize: 10 }} />
                  <Tooltip contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: 11 }} />
                  <Bar dataKey="eps_estimate" name="Est. EPS ($)" fill="#64748b" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="eps_actual" name="Actual EPS ($)" fill="#10b981" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-400">
              Historical quarterly EPS surprises unavailable for this ticker (common for ETFs or recent IPOs). Use the SEC 8-K &amp; Earnings Call links above.
            </p>
          )}
        </div>

        {/* Options Sentiment (Read-Only Signal) */}
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-amber-300">
              <Gauge className="h-3.5 w-3.5" /> Options Market Sentiment (Put vs. Call)
            </h4>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                opt.sentiment_label.startsWith("Bullish")
                  ? "bg-emerald-500/15 text-emerald-300"
                  : opt.sentiment_label.startsWith("Bearish")
                  ? "bg-rose-500/15 text-rose-300"
                  : "bg-slate-800 text-slate-300"
              }`}
            >
              {opt.sentiment_label}
            </span>
          </div>

          {opt.available ? (
            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <p className="text-[10px] uppercase text-slate-400">
                  Put/Call Vol Ratio <InfoTip termKey="put_call" />
                </p>
                <p className="mt-0.5 text-base font-bold text-white">
                  {fmtNum(opt.put_call_volume_ratio)}
                </p>
                <p className="text-[10px] text-slate-400">
                  P {opt.put_volume.toLocaleString()} / C {opt.call_volume.toLocaleString()}
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <p className="text-[10px] uppercase text-slate-400">
                  Put/Call OI Ratio <InfoTip termKey="put_call" />
                </p>
                <p className="mt-0.5 text-base font-bold text-white">
                  {fmtNum(opt.put_call_oi_ratio)}
                </p>
                <p className="text-[10px] text-slate-400">Exp {opt.expiration}</p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                <p className="text-[10px] uppercase text-slate-400">
                  Max Pain / ATM IV <InfoTip termKey="max_pain" />
                </p>
                <p className="mt-0.5 text-base font-bold text-sky-300">
                  {opt.max_pain_price ? `$${opt.max_pain_price}` : "—"}
                </p>
                <p className="text-[10px] text-slate-400">
                  IV {fmtNum(opt.avg_implied_vol_pct, "%")}
                </p>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-slate-400">
              No active options chain data available for {intel.ticker}.
            </p>
          )}
          <p className="mt-2.5 flex items-center gap-1 text-[10px] text-slate-500">
            <ShieldAlert className="h-3 w-3 shrink-0 text-emerald-400" />
            {opt.halal_note}
          </p>
        </div>
      </div>

      {/* Row 2: Analyst Targets, Fundamentals & Pro Technicals */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Analyst Consensus */}
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs">
          <h4 className="flex items-center gap-1.5 font-bold uppercase tracking-wide text-sky-300">
            <Target className="h-3.5 w-3.5" /> Wall Street Price Targets
          </h4>
          <div className="mt-2.5 flex items-baseline justify-between">
            <span className="text-lg font-bold text-white">
              {analyst.target_mean ? `$${analyst.target_mean}` : "—"}
            </span>
            <span
              className={`font-semibold ${
                (analyst.implied_upside_pct ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
            >
              {analyst.implied_upside_pct !== null
                ? `${analyst.implied_upside_pct >= 0 ? "+" : ""}${analyst.implied_upside_pct}% vs current`
                : "No consensus"}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Rating: <strong className="text-white">{analyst.rating_key || "N/A"}</strong>
            {analyst.analyst_count ? ` (${analyst.analyst_count} analysts)` : ""}
          </p>
          <div className="mt-2 flex justify-between text-[11px] text-slate-400">
            <span>Low: {analyst.target_low ? `$${analyst.target_low}` : "—"}</span>
            <span>Mean: {analyst.target_mean ? `$${analyst.target_mean}` : "—"}</span>
            <span>High: {analyst.target_high ? `$${analyst.target_high}` : "—"}</span>
          </div>
        </div>

        {/* Fundamentals, Dividend Safety & Short Interest */}
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs">
          <h4 className="font-bold uppercase tracking-wide text-purple-300">
            Valuation, Dividend Safety &amp; Short Interest
          </h4>
          <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-400">Fwd P/E <InfoTip termKey="forward_pe" />:</span>
              <strong className="text-white">{fmtNum(f.forward_pe, "x")}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">PEG / EV <InfoTip termKey="peg" />:</span>
              <strong className="text-white">
                {fmtNum(f.peg_ratio)} / {fmtNum(f.ev_to_ebitda, "x")}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">ROE / FCF <InfoTip termKey="fcf_yield" />:</span>
              <strong className="text-white">
                {fmtNum(f.roe_pct, "%")} / {fmtNum(f.fcf_yield_pct, "%")}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Payout <InfoTip termKey="payout_ratio" />:</span>
              <strong
                className={
                  f.dividend_safety.includes("Trap")
                    ? "text-rose-400"
                    : f.dividend_safety.includes("Safe")
                    ? "text-emerald-400"
                    : "text-white"
                }
              >
                {fmtNum(f.payout_ratio_pct, "%")} ({f.dividend_safety})
              </strong>
            </div>
            <div className="col-span-2 flex justify-between border-t border-slate-800/70 pt-1">
              <span className="text-slate-400">Short % of Float / Days to Cover <InfoTip termKey="short_interest" />:</span>
              <strong className="text-amber-300">
                {fmtNum(f.short_pct_float, "%")} / {fmtNum(f.short_ratio_days, "d")}
              </strong>
            </div>
          </div>
        </div>

        {/* Pro Technicals: MACD, Bollinger Bands & Volume Spike */}
        <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs">
          <h4 className="flex items-center gap-1.5 font-bold uppercase tracking-wide text-emerald-300">
            <Activity className="h-3.5 w-3.5" /> MACD, Bollinger Bands &amp; Volume
          </h4>
          <div className="mt-2.5 space-y-1.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-400">MACD (12,26,9) <InfoTip termKey="macd" />:</span>
              <strong
                className={
                  t.macd_trend.includes("Bullish")
                    ? "text-emerald-400"
                    : t.macd_trend.includes("Bearish")
                    ? "text-rose-400"
                    : "text-white"
                }
              >
                {fmtNum(t.macd)} ({t.macd_trend})
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Bollinger (20D ±2σ) <InfoTip termKey="bollinger" />:</span>
              <strong className="text-white">
                {t.bb_lower && t.bb_upper ? `$${t.bb_lower} – $${t.bb_upper}` : "—"}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Bollinger %B:</span>
              <strong className="text-sky-300">
                {fmtNum(t.bb_percent_b, "%")} · {t.bb_signal}
              </strong>
            </div>
            <div className="flex justify-between border-t border-slate-800/70 pt-1">
              <span className="text-slate-400">Volume Spike (vs 20D) <InfoTip termKey="volume_spike" />:</span>
              <strong
                className={
                  (t.volume_spike_ratio ?? 1) >= 1.5 ? "text-amber-300" : "text-white"
                }
              >
                {fmtNum(t.volume_spike_ratio, "x")}
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Ownership Breakdown & Recent Insider Trading (SEC Form 4) */}
      {(ownership || insiders) && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Ownership Donut & Top Institutions */}
          <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs">
            <h4 className="flex items-center gap-1.5 font-bold uppercase tracking-wide text-sky-300">
              <Building2 className="h-3.5 w-3.5" /> Ownership Breakdown &amp; Top Institutions
            </h4>
            {ownershipData.length > 0 ? (
              <div className="mt-3 grid grid-cols-1 items-center gap-3 sm:grid-cols-2">
                <div className="h-36">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={ownershipData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={32}
                        outerRadius={54}
                        paddingAngle={2}
                      >
                        {ownershipData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ backgroundColor: "#0f172a", borderColor: "#334155", fontSize: 11 }}
                        formatter={(v: number) => `${v}%`}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2 text-[11px]">
                  <div className="space-y-1">
                    {ownershipData.map((d) => (
                      <div key={d.name} className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-slate-300">
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: d.color }}
                          />
                          {d.name}
                        </span>
                        <strong className="font-mono text-white">{d.value}%</strong>
                      </div>
                    ))}
                  </div>
                  {ownership && ownership.top_holders.length > 0 && (
                    <div className="border-t border-slate-800 pt-1.5">
                      <p className="text-[10px] uppercase text-slate-400">Top Institutional Holders</p>
                      <ul className="mt-1 space-y-0.5 text-[10px] text-slate-300">
                        {ownership.top_holders.slice(0, 4).map((h) => (
                          <li key={h.name} className="flex justify-between gap-2">
                            <span className="truncate">{h.name}</span>
                            <span className="shrink-0 font-mono text-slate-400">
                              {h.pct_held !== null ? `${h.pct_held}%` : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-400">
                Institutional ownership breakdown unavailable for {intel.ticker}.
              </p>
            )}
          </div>

          {/* Recent Insider Transactions */}
          <div className="print-card rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="flex items-center gap-1.5 font-bold uppercase tracking-wide text-amber-300">
                <Users className="h-3.5 w-3.5" /> Recent Insider Activity
              </h4>
              <div className="flex items-center gap-2">
                {insiders && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      insiders.net_sentiment === "Net Buying"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : insiders.net_sentiment === "Net Selling"
                        ? "bg-rose-500/15 text-rose-300"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {insiders.net_sentiment} ({insiders.buys_count}B / {insiders.sells_count}S)
                  </span>
                )}
                {insiders?.sec_form4_url && (
                  <a
                    href={insiders.sec_form4_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] text-sky-300 hover:underline"
                  >
                    SEC Form 4 <ExternalLink className="h-2.5 w-2.5" />
                  </a>
                )}
              </div>
            </div>

            {insiders && insiders.recent_transactions.length > 0 ? (
              <div className="mt-2.5 overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                    <tr>
                      <th className="py-1 pr-2">Insider</th>
                      <th className="py-1 pr-2">Action</th>
                      <th className="py-1 pr-2 text-right">Shares</th>
                      <th className="py-1 text-right">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {insiders.recent_transactions.slice(0, 5).map((tx, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 pr-2 text-slate-200">
                          <div className="truncate font-medium">{tx.insider}</div>
                          {tx.relation && (
                            <div className="truncate text-[10px] text-slate-500">{tx.relation}</div>
                          )}
                        </td>
                        <td className="py-1.5 pr-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                              tx.action === "Buy"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : tx.action === "Sell"
                                ? "bg-rose-500/15 text-rose-300"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {tx.action}
                          </span>
                        </td>
                        <td className="py-1.5 pr-2 text-right font-mono text-slate-300">
                          {tx.shares ? tx.shares.toLocaleString() : "—"}
                        </td>
                        <td className="py-1.5 text-right font-mono text-slate-400">
                          {tx.date || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 text-xs text-slate-400">
                No recent open-market insider transactions reported. Check SEC Form 4 filings above.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
