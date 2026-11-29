import { useEffect, useRef, useState } from "react";
import { HelpCircle, X } from "lucide-react";

export interface TermDefinition {
  title: string;
  plain: string;
  rule: string;
  example?: string;
}

export const TERM_GLOSSARY: Record<string, TermDefinition> = {
  sharpe: {
    title: "Sharpe Ratio",
    plain: "Measures how much extra return you earn above safe US Treasuries for every unit of total risk (volatility).",
    rule: "> 1.0 is strong; > 1.5 is institutional-grade; < 0.5 means you aren't being paid enough for the swings.",
    example: "Two funds both return 10%, but the calmer one has a higher Sharpe Ratio.",
  },
  sortino: {
    title: "Sortino Ratio",
    plain: "Like Sharpe, but only penalizes downside drops — it never punishes upside rallies.",
    rule: "Higher is better (> 1.5 is very strong).",
  },
  beta: {
    title: "Beta (Market Sensitivity)",
    plain: "Shows how strongly a stock or portfolio moves compared to the S&P 500.",
    rule: "1.0 = moves with market; < 0.8 = defensive/calmer; > 1.3 = amplified swings.",
    example: "Beta 1.4 tends to move ~14% when the S&P 500 moves 10%.",
  },
  hhi: {
    title: "HHI (Concentration Index)",
    plain: "Herfindahl-Hirschman Index measures how concentrated your portfolio is (0 to 1).",
    rule: "< 0.15 = well diversified; 0.15–0.25 = moderate; > 0.30 = concentrated in a few names.",
  },
  max_drawdown: {
    title: "Max Drawdown",
    plain: "The worst peak-to-trough percentage drop before recovering to a new high.",
    rule: "Smaller drops are easier to hold through without panic selling.",
  },
  snowflake: {
    title: "5-Pillar Visual Snowflake",
    plain: "Simply Wall St-style 5-axis health check scoring Value, Future, Past, Health, and Dividend (0–6 automated checks each = 30 max).",
    rule: "≥ 18/30 (Green) = strong fundamentals; 11–17 (Amber) = mixed; < 11 (Red) = caution.",
  },
  put_call: {
    title: "Put/Call Ratio (Read-Only Sentiment)",
    plain: "Compares bearish Put option activity to bullish Call option activity. Used strictly as a read-only market sentiment gauge (like VIX).",
    rule: "< 0.70 = Bullish (call-heavy); 0.70–1.0 = Neutral; > 1.0 = Bearish / heavy hedging.",
    example: "Trading options remains strictly blocked by the Halal Pre-Trade Gate.",
  },
  max_pain: {
    title: "Options Max Pain & ATM IV",
    plain: "Max Pain is the strike price where the most option contracts expire worthless. ATM IV (Implied Volatility) is the market's expected annualized price swing.",
    rule: "High IV (> 50%) signals big expected moves (e.g. around earnings).",
  },
  forward_pe: {
    title: "Forward P/E Ratio",
    plain: "Today's share price divided by Wall Street's expected earnings per share over the next 12 months.",
    rule: "< 20x is generally reasonable; > 35x prices in very fast future growth.",
  },
  peg: {
    title: "PEG Ratio & EV/EBITDA",
    plain: "PEG divides P/E by expected earnings growth rate. EV/EBITDA compares total business value (including debt) to operating cash earnings.",
    rule: "PEG < 1.5 and EV/EBITDA < 18x are generally attractive.",
  },
  fcf_yield: {
    title: "ROE & Free Cash Flow Yield",
    plain: "ROE (Return on Equity) shows how efficiently a company turns shareholder capital into profit. FCF Yield is annual Free Cash Flow divided by Market Cap.",
    rule: "ROE > 15% and FCF Yield > 3% signal a high-quality cash generator.",
  },
  payout_ratio: {
    title: "Dividend Payout Ratio",
    plain: "The percentage of a company's earnings paid out as cash dividends.",
    rule: "< 60% = Safe with room to grow; > 85% = Yield-trap risk (dividend could be cut).",
  },
  short_interest: {
    title: "Short % of Float & Days to Cover",
    plain: "Percentage of tradable shares currently borrowed and bet against by short sellers. Days to Cover is how many normal trading days it would take shorts to buy back.",
    rule: "< 5% is normal; > 10% signals heavy skepticism (or potential short-squeeze volatility).",
  },
  macd: {
    title: "MACD (12, 26, 9)",
    plain: "Moving Average Convergence Divergence compares fast (12-day) vs. slow (26-day) price momentum against a 9-day signal line.",
    rule: "Above signal line = Bullish momentum; below = Bearish momentum.",
  },
  bollinger: {
    title: "Bollinger Bands (20D ± 2σ) & %B",
    plain: "A 20-day price channel set 2 standard deviations above and below the average. %B shows where price sits inside the channel (0% = bottom, 100% = top).",
    rule: "> 95%B = Stretched/overbought; < 5%B = Oversold near lower band.",
  },
  volume_spike: {
    title: "Volume Spike Ratio",
    plain: "Today's share trading volume divided by the 20-day average daily volume.",
    rule: "≥ 1.5x signals unusual institutional buying/selling or major news.",
  },
  current_ratio: {
    title: "Current Ratio & Debt/Equity",
    plain: "Current Ratio = Short-term assets ÷ short-term liabilities. Debt/Equity compares total debt to shareholder equity.",
    rule: "Current Ratio ≥ 1.2x and Debt/Equity < 80% signal a healthy balance sheet.",
  },
  rsi: {
    title: "14-Day RSI (Relative Strength Index)",
    plain: "Momentum oscillator from 0 to 100 measuring recent speed of gains vs. losses.",
    rule: "≥ 70 = Overbought (stretched); ≤ 30 = Oversold; 30–70 = Neutral.",
  },
};

interface InfoTipProps {
  termKey: keyof typeof TERM_GLOSSARY | string;
  className?: string;
}

export function InfoTip({ termKey, className = "" }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement | null>(null);
  const def = TERM_GLOSSARY[termKey];

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!def) return null;

  return (
    <span ref={ref} className={`relative inline-flex items-center align-middle ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Explain ${def.title}`}
        title={`Tap to explain ${def.title}`}
        className="no-print ml-1 inline-flex h-4 w-4 items-center justify-center rounded-full text-slate-400 transition hover:bg-sky-500/20 hover:text-sky-300 focus:outline-none"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={def.title}
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-sm rounded-xl border border-sky-500/40 bg-slate-950/95 p-3.5 text-left text-xs shadow-2xl backdrop-blur sm:absolute sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-6 sm:w-72 sm:-translate-x-1/2"
        >
          <div className="flex items-start justify-between gap-2">
            <p className="font-bold text-sky-300">{def.title}</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1.5 leading-relaxed text-slate-200">{def.plain}</p>
          <p className="mt-1.5 rounded-md bg-slate-900 px-2 py-1 text-[11px] text-emerald-300">
            <strong className="text-emerald-200">Rule of thumb:</strong> {def.rule}
          </p>
          {def.example && (
            <p className="mt-1.5 text-[11px] italic text-slate-400">{def.example}</p>
          )}
        </div>
      )}
    </span>
  );
}
