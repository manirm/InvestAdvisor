import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { searchTickers, type TickerSearchResult } from "@/lib/market/liveMarket";

interface TickerSearchInputProps {
  value: string;
  onSelect: (ticker: string) => void;
  placeholder?: string;
}

export function TickerSearchInput({
  value,
  onSelect,
  placeholder = "Type company name or ticker (e.g. Apple, Costco, MSFT)...",
}: TickerSearchInputProps) {
  const [query, setQuery] = useState(value);
  const [results, setResults] = useState<TickerSearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const [searching, setSearching] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      setSearching(true);
      const matches = await searchTickers(trimmed);
      setResults(matches);
      setActiveIdx(-1);
      setSearching(false);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  const commitSelection = (ticker: string) => {
    const clean = ticker.trim().toUpperCase();
    if (!clean) return;
    setQuery(clean);
    setOpen(false);
    onSelect(clean);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActiveIdx((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (open && activeIdx >= 0 && results[activeIdx]) {
        commitSelection(results[activeIdx].ticker);
      } else if (results.length > 0 && open && query.trim().includes(" ")) {
        // If user typed a company name with spaces and hit Enter, pick top match
        commitSelection(results[0].ticker);
      } else {
        commitSelection(query);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative mt-1">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-8 pr-3 text-sm font-semibold text-white placeholder-slate-500 focus:border-emerald-500/60 focus:outline-none"
        />
      </div>

      {open && (results.length > 0 || searching) && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
          {searching && results.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-slate-400">Searching companies...</div>
          ) : (
            results.map((item, idx) => (
              <button
                key={`${item.ticker}-${idx}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  commitSelection(item.ticker);
                }}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition ${
                  idx === activeIdx
                    ? "bg-emerald-500/20 text-white"
                    : "text-slate-200 hover:bg-slate-800"
                }`}
              >
                <div className="min-w-0">
                  <span className="font-bold text-emerald-300">{item.ticker}</span>
                  <span className="ml-2 truncate text-slate-300">{item.name}</span>
                </div>
                <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                  {item.type} · {item.exchange}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
