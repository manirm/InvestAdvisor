import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LayoutGrid, X } from "lucide-react";

export interface NavTabItem<T extends string = string> {
  id: T;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface TabNavBarProps<T extends string> {
  tabs: Array<NavTabItem<T>>;
  activeTab: T;
  onSelectTab: (id: T) => void;
}

export function TabNavBar<T extends string>({
  tabs,
  activeTab,
  onSelectTab,
}: TabNavBarProps<T>) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [gridOpen, setGridOpen] = useState(false);

  const updateScrollEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 6);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 6);
  }, []);

  useEffect(() => {
    updateScrollEdges();
    const el = scrollRef.current;
    if (!el) return;
    const onResize = () => updateScrollEdges();
    el.addEventListener("scroll", updateScrollEdges, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      el.removeEventListener("scroll", updateScrollEdges);
      window.removeEventListener("resize", onResize);
    };
  }, [updateScrollEdges, tabs.length]);

  // Smoothly scroll the active tab into view when changed
  useEffect(() => {
    const btn = btnRefs.current[activeTab];
    if (btn && typeof btn.scrollIntoView === "function") {
      btn.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
    }
    const t = window.setTimeout(updateScrollEdges, 300);
    return () => window.clearTimeout(t);
  }, [activeTab, updateScrollEdges]);

  const scrollByAmount = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <>
      <div className="mx-auto max-w-7xl px-4 pb-2 sm:px-6">
        <div className="flex items-center gap-1.5">
          {/* 1-Tap "All Tools" Grid Menu Trigger */}
          <button
            type="button"
            onClick={() => setGridOpen(true)}
            title="Show all tools in a grid"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-emerald-300" />
            <span>All ({tabs.length})</span>
          </button>

          {/* Scrollable Tab Strip with Edge Fades & Chevrons */}
          <div className="relative min-w-0 flex-1">
            {canScrollLeft && (
              <div className="pointer-events-none absolute inset-y-0 left-0 z-10 flex items-center bg-gradient-to-r from-[#090d16] via-[#090d16]/90 to-transparent pr-5">
                <button
                  type="button"
                  onClick={() => scrollByAmount(-200)}
                  aria-label="Scroll tabs left"
                  className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-full border border-slate-700 bg-slate-900/95 text-slate-200 shadow hover:border-emerald-500/50 hover:text-white"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
              </div>
            )}

            <div
              ref={scrollRef}
              className="no-scrollbar flex gap-1 overflow-x-auto scroll-smooth"
            >
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      btnRefs.current[tab.id] = el;
                    }}
                    type="button"
                    onClick={() => onSelectTab(tab.id)}
                    className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs transition ${
                      isActive
                        ? "bg-emerald-500 font-semibold text-slate-950 shadow-md shadow-emerald-950/50"
                        : "font-medium text-slate-400 hover:bg-slate-800/70 hover:text-slate-100"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {canScrollRight && (
              <div className="pointer-events-none absolute inset-y-0 right-0 z-10 flex items-center bg-gradient-to-l from-[#090d16] via-[#090d16]/90 to-transparent pl-5">
                <button
                  type="button"
                  onClick={() => scrollByAmount(200)}
                  aria-label="Scroll tabs right"
                  className="pointer-events-auto flex h-7 w-7 items-center justify-center rounded-full border border-emerald-500/40 bg-slate-900/95 text-emerald-300 shadow hover:bg-emerald-500/20"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2-Column Visual All-Tools Drawer Modal */}
      {gridOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setGridOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <LayoutGrid className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold text-white">
                  All InvestAdvisor Tools ({tabs.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setGridOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      onSelectTab(tab.id);
                      setGridOpen(false);
                    }}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                      isActive
                        ? "border-emerald-500/60 bg-emerald-500/15 text-white"
                        : "border-slate-800 bg-slate-950/70 text-slate-200 hover:border-slate-700 hover:bg-slate-800/70"
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                        isActive
                          ? "bg-emerald-500 text-slate-950"
                          : "bg-slate-800 text-emerald-400"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold">{tab.label}</p>
                      <p className="mt-0.5 line-clamp-2 text-[10px] text-slate-400">{tab.hint}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
