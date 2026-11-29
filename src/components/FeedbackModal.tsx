import React, { useState } from "react";
import { Check, Copy, MessageSquarePlus, Send, Star, X } from "lucide-react";

interface FeedbackModalProps {
  activeTab: string;
  onClose: () => void;
}

const CATEGORIES = [
  { id: "confusing_term", label: "Confusing Term / Metric" },
  { id: "feature_idea", label: "Feature Idea" },
  { id: "bug", label: "Bug / Glitch" },
  { id: "general", label: "General Feedback" },
] as const;

export function FeedbackModal({ activeTab, onClose }: FeedbackModalProps) {
  const [category, setCategory] = useState<string>("confusing_term");
  const [rating, setRating] = useState<number>(5);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentMode, setSentMode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const formattedText = `[InvestAdvisor Feedback]\nCategory: ${category}\nTab: ${activeTab}\nRating: ${rating}/5\nMessage: ${message.trim()}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) {
      setError("Please enter a short note before sending.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          tab: activeTab,
          rating,
          message: message.trim(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { delivered?: string };
      setSentMode(json.delivered || "saved");
    } catch {
      setSentMode("client_fallback");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formattedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-950 p-5 text-xs shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <MessageSquarePlus className="h-4 w-4 text-sky-400" />
            Send App Feedback
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {sentMode ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-emerald-200">
              <p className="flex items-center gap-1.5 font-semibold">
                <Check className="h-4 w-4 text-emerald-400" />
                {sentMode === "webhook"
                  ? "Thank you! Your feedback was sent directly to the developer."
                  : "Feedback ready! Tap Copy Message below to send via WhatsApp, SMS, or Email."}
              </p>
              <p className="mt-1 text-[11px] text-emerald-300/80">
                Current tab ({activeTab}) was automatically included.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-semibold text-slate-200 hover:border-sky-500/50"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied!" : "Copy Message"}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-500"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-3 space-y-3">
            <p className="text-[11px] text-slate-400">
              Spotted a confusing metric, bug, or feature idea on the <strong className="text-slate-200">{activeTab}</strong> tab? Let us know!
            </p>

            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-400">
                Category
              </label>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                      category === c.id
                        ? "border-sky-500/60 bg-sky-500/15 text-sky-200"
                        : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-400">
                Quick Rating
              </label>
              <div className="mt-1 flex items-center gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setRating(n)}
                    className="p-0.5"
                    aria-label={`Rate ${n} out of 5`}
                  >
                    <Star
                      className={`h-5 w-5 ${
                        n <= rating ? "fill-amber-400 text-amber-400" : "text-slate-600"
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-400">
                Your Feedback
              </label>
              <textarea
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder='e.g. "I was not sure what Max Pain means" or "Love the Snowflake chart!"'
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 p-2.5 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            {error && <p className="text-[11px] text-rose-400">{error}</p>}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-700 px-3 py-1.5 font-semibold text-slate-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {submitting ? "Sending..." : "Send Feedback"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
