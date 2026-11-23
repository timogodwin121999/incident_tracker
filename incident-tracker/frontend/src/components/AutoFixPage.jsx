import React, { useState, useEffect, useRef } from 'react';
import MarkdownRenderer from './common/MarkdownRenderer.jsx';

export function AutoFixPage({ incidentId, onNavigateToDetails, onBackToHome }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [currentStep, setCurrentStep] = useState(1);
  const hasRequestedRef = useRef(false);

  const runAutoFix = async () => {
    setLoading(true);
    setError(null);
    setCurrentStep(1);

    // Visual step progression while waiting for server
    const stepTimer1 = setTimeout(() => setCurrentStep(2), 1200);
    const stepTimer2 = setTimeout(() => setCurrentStep(3), 3200);
    const stepTimer3 = setTimeout(() => setCurrentStep(4), 6500);

    try {
      const res = await fetch(`/api/incidents/${incidentId}/autofix`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();

      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
      clearTimeout(stepTimer3);

      if (data.success) {
        setCurrentStep(5);
        setResult(data);
      } else {
        setError(data.error || 'Failed to generate autonomous fix and Pull Request.');
      }
    } catch (err) {
      clearTimeout(stepTimer1);
      clearTimeout(stepTimer2);
      clearTimeout(stepTimer3);
      setError(err.message || 'Network error while attempting autonomous fix.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (incidentId && !hasRequestedRef.current) {
      hasRequestedRef.current = true;
      runAutoFix();
    }
  }, [incidentId]);

  const copyPrUrl = () => {
    if (!result?.prUrl) return;
    navigator.clipboard.writeText(result.prUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 3000);
  };

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100 flex flex-col font-sans">
      {/* Top Navbar */}
      <header className="px-6 py-4 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md sticky top-0 z-30 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToHome}
            className="p-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 transition cursor-pointer"
            title="Back to Incidents Dashboard"
          >
            ←
          </button>
          <div className="flex items-center gap-2">
            <span className="text-xl">⚡</span>
            <div>
              <h1 className="text-sm font-bold text-white flex items-center gap-2">
                <span>Autonomous Incident Auto-Fix</span>
                <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono text-xs border border-rose-500/30 font-semibold">
                  INC-{incidentId}
                </span>
                {result && (
                  <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-mono text-xs border border-purple-500/30 font-semibold">
                    🚀 PR_RAISED
                  </span>
                )}
              </h1>
              <p className="text-[11px] text-slate-400">
                Zero-touch AI diagnosis, automatic GitHub Pull Request generation, and team email dispatch
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => onNavigateToDetails(incidentId)}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs border border-slate-700 font-medium transition cursor-pointer"
          >
            📋 Incident Details
          </button>
          <button
            onClick={onBackToHome}
            className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white text-xs border border-slate-800 transition cursor-pointer"
          >
            Dashboard
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* Loading Pipeline View */}
        {loading && (
          <div className="p-8 sm:p-12 bg-slate-900/90 border border-slate-800 rounded-2xl shadow-2xl space-y-8 animate-fadeIn text-center max-w-3xl mx-auto my-12">
            <div className="space-y-3">
              <div className="relative inline-flex items-center justify-center">
                <div className="w-16 h-16 rounded-full border-4 border-emerald-500/20 border-t-emerald-500 animate-spin"></div>
                <span className="absolute text-2xl">⚡</span>
              </div>
              <h2 className="text-lg font-bold text-white">
                Auto-Fixing Incident INC-{incidentId}...
              </h2>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Incident Tracker is autonomously reviewing the failure logs, consulting the database schema, generating a defensive code patch with Google Gemini, opening a Pull Request on GitHub, and notifying the team via email.
              </p>
            </div>

            {/* Stepper Progress */}
            <div className="space-y-3 text-left max-w-md mx-auto pt-4 border-t border-slate-800/80">
              <div className={`flex items-center gap-3 p-2.5 rounded-lg border transition ${currentStep >= 1 ? 'bg-slate-950 border-slate-700 text-slate-200' : 'opacity-40 border-transparent text-slate-500'}`}>
                <span className="text-sm font-bold font-mono">{currentStep > 1 ? '✓' : '1.'}</span>
                <span className="text-xs font-medium">Read incident stack trace & correlation trail</span>
                {currentStep === 1 && <span className="ml-auto inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>}
              </div>

              <div className={`flex items-center gap-3 p-2.5 rounded-lg border transition ${currentStep >= 2 ? 'bg-slate-950 border-slate-700 text-slate-200' : 'opacity-40 border-transparent text-slate-500'}`}>
                <span className="text-sm font-bold font-mono">{currentStep > 2 ? '✓' : '2.'}</span>
                <span className="text-xs font-medium">Fetch source code & schema.prisma from GitHub</span>
                {currentStep === 2 && <span className="ml-auto inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>}
              </div>

              <div className={`flex items-center gap-3 p-2.5 rounded-lg border transition ${currentStep >= 3 ? 'bg-slate-950 border-slate-700 text-slate-200' : 'opacity-40 border-transparent text-slate-500'}`}>
                <span className="text-sm font-bold font-mono">{currentStep > 3 ? '✓' : '3.'}</span>
                <span className="text-xs font-medium">Google Gemini analyzing failure & generating code patch</span>
                {currentStep === 3 && <span className="ml-auto inline-block w-2 h-2 rounded-full bg-amber-400 animate-pulse"></span>}
              </div>

              <div className={`flex items-center gap-3 p-2.5 rounded-lg border transition ${currentStep >= 4 ? 'bg-slate-950 border-slate-700 text-slate-200' : 'opacity-40 border-transparent text-slate-500'}`}>
                <span className="text-sm font-bold font-mono">{currentStep > 4 ? '✓' : '4.'}</span>
                <span className="text-xs font-medium">Creating branch, raising single PR & dispatching email</span>
                {currentStep === 4 && <span className="ml-auto inline-block w-2 h-2 rounded-full bg-sky-400 animate-pulse"></span>}
              </div>
            </div>
          </div>
        )}

        {/* Error View */}
        {!loading && error && (
          <div className="p-8 bg-rose-950/20 border border-rose-900/60 rounded-2xl shadow-xl max-w-2xl mx-auto space-y-5 animate-fadeIn">
            <div className="flex items-center gap-3 text-rose-400">
              <span className="text-2xl">⚠️</span>
              <h2 className="text-base font-bold">Auto-Fix Pipeline Encountered an Error</h2>
            </div>
            <div className="p-4 bg-slate-950 border border-rose-900/40 rounded-xl text-xs font-mono text-rose-300 leading-relaxed whitespace-pre-wrap">
              {error}
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                onClick={runAutoFix}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs transition cursor-pointer"
              >
                ↻ Retry Auto-Fix
              </button>
              <button
                onClick={() => onNavigateToDetails(incidentId)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs border border-slate-700 transition cursor-pointer"
              >
                Open Incident in Details Page
              </button>
            </div>
          </div>
        )}

        {/* Success / PR View */}
        {!loading && result && (
          <div className="space-y-6 animate-fadeIn">
            {/* Hero Success Banner */}
            <div className="p-6 sm:p-8 bg-gradient-to-r from-emerald-950/40 via-slate-900 to-teal-950/40 border border-emerald-500/40 rounded-2xl shadow-2xl relative overflow-hidden">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 relative z-10">
                <div className="space-y-2 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
                      {result.alreadyExisted ? 'Pull Request Ready (Live on GitHub)' : 'Single Pull Request Created'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-xs border border-slate-700">
                      PR #{result.prNumber}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-purple-950 text-purple-300 font-mono text-xs border border-purple-800">
                      STATUS: PR_RAISED
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 font-mono text-xs border border-emerald-800">
                      OPEN
                    </span>
                  </div>

                  <h2 className="text-xl sm:text-2xl font-black text-white leading-tight">
                    {result.title}
                  </h2>

                  <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono pt-1">
                    <div>
                      <span className="text-slate-500">Target File: </span>
                      <span className="text-sky-300 font-semibold">{result.filePath}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Branch: </span>
                      <span className="text-amber-300">{result.targetBranch}</span>
                      <span className="text-slate-500"> → </span>
                      <span className="text-emerald-300">{result.baseBranch || 'main'}</span>
                    </div>
                  </div>
                </div>

                {/* Primary PR Action Buttons */}
                <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 shrink-0">
                  <a
                    href={result.prUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-6 py-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm text-center shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition hover:scale-102 active:scale-98 cursor-pointer"
                  >
                    <span>View Pull Request on GitHub #{result.prNumber} ↗</span>
                  </a>

                  <button
                    onClick={copyPrUrl}
                    className="px-4 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <span>{copiedLink ? '✓ Copied PR URL!' : '📋 Copy PR Link'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* AI Analysis & Fix Rationale Section (Code diff omitted per request) */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4 text-xs">
              <div className="flex items-center gap-2 text-slate-200 font-semibold text-xs pb-2 border-b border-slate-800">
                <span>🤖</span>
                <span>Gemini AI Root Cause Analysis & Fix Rationale</span>
              </div>

              {result.review ? (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-5 shadow-inner">
                  <MarkdownRenderer text={result.review} />
                </div>
              ) : (
                <div className="text-slate-400 py-6 text-center">
                  No detailed review text returned for this incident.
                </div>
              )}
            </div>

            {/* Bottom Footer Actions */}
            <div className="flex items-center justify-between p-4 bg-slate-900/80 border border-slate-800 rounded-xl text-xs text-slate-400">
              <button
                onClick={onBackToHome}
                className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-semibold transition cursor-pointer"
              >
                <span>← Back to Incidents Table</span>
              </button>

              <button
                onClick={() => onNavigateToDetails(incidentId)}
                className="flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition cursor-pointer"
              >
                <span>Open Full Incident Details ({incidentId}) →</span>
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default AutoFixPage;
