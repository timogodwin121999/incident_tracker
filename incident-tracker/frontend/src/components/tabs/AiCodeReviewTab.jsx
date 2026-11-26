import React from 'react';
import MarkdownRenderer from '../common/MarkdownRenderer.jsx';

export function AiCodeReviewTab({
  aiReview,
  aiReviewDetails,
  loadingReview,
  reviewError,
  reviewCached,
  selectedModel,
  onModelChange,
  onRegenerate,
  onOpenPrEditor
}) {
  const displayReview = aiReviewDetails?.review_markdown || aiReview;
  return (
    <div className="space-y-4">
      {/* Header with Google Gemini Badge & Model Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-gradient-to-r from-amber-950/30 via-slate-900 to-rose-950/30 border border-amber-900/40 rounded-xl">
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-500/20 to-rose-500/20 text-amber-300 font-semibold text-xs border border-amber-500/30">
            <span>✨ Google Gemini</span>
          </span>

          {/* Dynamic Model Selector: gemini-2.5-flash (Default) vs other Gemini models */}
          <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1 shadow-inner">
            <span className="text-slate-400 text-[11px] font-semibold">Model:</span>
            <select
              value={selectedModel}
              onChange={(e) => onModelChange(e.target.value)}
              className="bg-transparent text-amber-300 text-xs font-mono font-medium focus:outline-none cursor-pointer"
            >
              <option value="gemini-2.5-flash" className="bg-slate-900 text-slate-100">
                gemini-2.5-flash (Default)
              </option>
              <option value="gemini-3.5-flash-lite" className="bg-slate-900 text-slate-100">
                gemini-3.5-flash-lite
              </option>
              <option value="gemini-3.8-flash" className="bg-slate-900 text-slate-100">
                gemini-3.8-flash
              </option>
            </select>
          </div>

          {reviewCached ? (
            <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-mono">
              ⚡ Cached (0 API calls)
            </span>
          ) : aiReview ? (
            <span className="px-2 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/30 text-[10px] font-mono">
              ✨ Active: {selectedModel}
            </span>
          ) : null}
        </div>

        {/* Action Buttons: Raise PR & Regenerate */}
        <div className="flex items-center gap-2">
          {displayReview && (
            <button
              type="button"
              onClick={onOpenPrEditor}
              className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md transition active:scale-95 cursor-pointer"
              title="Open PR creation dialog with AI proposed fix"
            >
              <span>🚀 Raise PR with this Fix</span>
            </button>
          )}

          <button
            type="button"
            onClick={onRegenerate}
            disabled={loadingReview}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-medium transition disabled:opacity-50 cursor-pointer"
            title="Force regenerate review using Google Gemini"
          >
            {loadingReview ? 'Analyzing...' : '↻ Regenerate'}
          </button>
        </div>
      </div>

      {/* Review Content */}
      {loadingReview ? (
        <div className="py-20 text-center text-slate-400 space-y-4 bg-slate-950/40 border border-slate-800 rounded-xl p-8">
          <div className="inline-block animate-spin rounded-full h-9 w-9 border-t-2 border-b-2 border-amber-400"></div>
          <div className="space-y-1">
            <div className="text-sm font-semibold text-amber-300">Google Gemini ({selectedModel}) is analyzing the incident...</div>
            <div className="text-xs text-slate-400">Generating root cause analysis and recommended code changes.</div>
          </div>
        </div>
      ) : reviewError ? (
        <div className="py-12 text-center text-rose-300 space-y-3 bg-rose-950/20 border border-rose-900/40 rounded-xl p-6">
          <div className="text-sm font-bold">Failed to Generate Code Review</div>
          <div className="text-xs font-mono max-w-lg mx-auto text-rose-400">{reviewError}</div>
          <button
            type="button"
            onClick={onRegenerate}
            className="px-3 py-1.5 rounded-lg bg-rose-800 hover:bg-rose-700 text-white text-xs font-semibold transition"
          >
            Retry Analysis
          </button>
        </div>
      ) : displayReview ? (
        <div className="space-y-4">
          {aiReviewDetails && (
            <div className="p-4 bg-slate-900/90 border border-emerald-500/30 rounded-xl grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-1">PR Target File</div>
                <div className="font-mono text-sky-300 break-all">{aiReviewDetails.fix_file_path || 'N/A'}</div>
              </div>
              <div className="md:col-span-2">
                <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold mb-1">PR-Ready Title (Saved in `incident_ai_reviews`)</div>
                <div className="font-mono text-emerald-300 font-semibold">{aiReviewDetails.pr_title || 'N/A'}</div>
              </div>
            </div>
          )}
          <div className="p-5 bg-slate-950 border border-slate-800 rounded-xl shadow-xl space-y-4">
            <MarkdownRenderer text={displayReview} />
          </div>
        </div>
      ) : (
        <div className="py-16 text-center text-slate-400 space-y-3 bg-slate-950/40 border border-slate-800 rounded-xl p-8">
          <div className="text-3xl">🤖</div>
          <div className="text-sm font-semibold text-slate-200">No AI Review Generated Yet</div>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            Click the button below to analyze this incident using Google Gemini ({selectedModel}).
          </p>
          <button
            type="button"
            onClick={onRegenerate}
            className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs transition cursor-pointer"
          >
            Generate Code Review
          </button>
        </div>
      )}
    </div>
  );
}

export default AiCodeReviewTab;
