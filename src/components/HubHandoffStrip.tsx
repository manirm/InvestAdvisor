import { ArrowUpRight } from "lucide-react";
import type { PortfolioAnalysis } from "@/types/finance";
import {
  buildHalalScreenerHandoffPayload,
  buildMirathHandoffPayload,
  buildRetiraHandoffPayload,
  buildZakatHandoffPayload,
  createHandoffUrl,
} from "@/lib/hub/hubAdapter";
import { fmtCurrency } from "@/lib/format";

interface HubHandoffStripProps {
  analysis: PortfolioAnalysis;
  activeStockTicker?: string;
}

export function HubHandoffStrip({ analysis, activeStockTicker }: HubHandoffStripProps) {
  const tickers = analysis.holdings.map((h) => h.ticker);
  if (activeStockTicker && !tickers.includes(activeStockTicker)) {
    tickers.push(activeStockTicker);
  }

  const cards = [
    {
      id: "retira",
      icon: "🏖️",
      title: "Send to Retira",
      metric: `${fmtCurrency(analysis.metrics.totalValue, true)} · ${analysis.metrics.expectedAnnualReturn}% exp.`,
      subtitle: "Retirement drawdown & tax-bucket projection",
      accent: "border-sky-500/30 hover:border-sky-400/60 bg-sky-500/5",
      href: createHandoffUrl("retira", buildRetiraHandoffPayload(analysis)),
    },
    {
      id: "zakat-calc",
      icon: "🌙",
      title: "Send to ZakatCalc",
      metric: `${fmtCurrency(analysis.zakatSummary.totalZakatableValue, true)} zakatable (~${fmtCurrency(analysis.zakatSummary.estimatedZakatDue)})`,
      subtitle: "Annual Zakat on stocks, cash & gold",
      accent: "border-purple-500/30 hover:border-purple-400/60 bg-purple-500/5",
      href: createHandoffUrl("zakat-calc", buildZakatHandoffPayload(analysis)),
    },
    {
      id: "halal-screener",
      icon: "📈",
      title: "Screen in HalalScreener",
      metric: `${tickers.length} tickers ready`,
      subtitle: "AAOIFI & Dow Jones Shariah screening",
      accent: "border-emerald-500/30 hover:border-emerald-400/60 bg-emerald-500/5",
      href: createHandoffUrl("halal-screener", buildHalalScreenerHandoffPayload(tickers)),
    },
    {
      id: "mirath-guide",
      icon: "⚖️",
      title: "Send to MirathGuide",
      metric: `3 tax buckets · ${fmtCurrency(analysis.metrics.totalValue, true)}`,
      subtitle: "Pre-fill estate & inheritance worksheet",
      accent: "border-amber-500/30 hover:border-amber-400/60 bg-amber-500/5",
      href: createHandoffUrl("mirath-guide", buildMirathHandoffPayload(analysis)),
    },
  ];

  return (
    <section className="no-print">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Family App Hub Handoffs (Private #handoff= URL Hash)
        </h2>
        <span className="text-[11px] text-slate-500">Zero server logging</span>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <a
            key={c.id}
            href={c.href}
            target="_blank"
            rel="noopener noreferrer"
            className={`group flex flex-col justify-between rounded-xl border p-3.5 transition active:scale-[0.985] ${c.accent}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-lg">{c.icon}</span>
                <span className="text-xs font-semibold text-white">{c.title}</span>
              </div>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
            </div>
            <div className="mt-2">
              <p className="text-xs font-medium text-slate-200">{c.metric}</p>
              <p className="text-[11px] text-slate-400">{c.subtitle}</p>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}
