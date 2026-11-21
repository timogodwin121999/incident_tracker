import React from 'react';
import { getPrStatusBadge } from '../common/Badges.jsx';

export function PullRequestsTab({
  incident,
  incidentPrs,
  loadingPrs,
  syncingPrs,
  prSyncMsg,
  onSyncPrs,
  onOpenPrEditor,
  onDismissSyncMsg
}) {
  return (
    <div className="space-y-4">
      {/* Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-950/80 border border-slate-800 rounded-xl">
        <div className="flex items-center gap-2">
          <span className="font-bold text-white text-sm flex items-center gap-2">
            <span>🚀 Pull Requests for INC-{incident.id}</span>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-mono text-xs border border-emerald-500/30">
              {incidentPrs.length} PR{incidentPrs.length !== 1 ? 's' : ''}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSyncPrs}
            disabled={loadingPrs || syncingPrs}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 text-xs font-medium transition disabled:opacity-50 flex items-center gap-1.5 shadow-sm cursor-pointer"
            title="Query GitHub API for current PR status (OPEN / MERGED / CLOSED) and update database"
          >
            <span className={syncingPrs ? 'animate-spin' : ''}>↻</span>
            <span>{syncingPrs ? 'Fetching from GitHub...' : 'Fetch & Update Status from GitHub'}</span>
          </button>
          <button
            type="button"
            onClick={onOpenPrEditor}
            className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow transition active:scale-95 cursor-pointer"
          >
            <span>+ Raise New PR</span>
          </button>
        </div>
      </div>

      {/* Sync status toast/banner */}
      {prSyncMsg && (
        <div className="p-3 bg-emerald-950/40 border border-emerald-800/60 rounded-xl text-emerald-300 text-xs flex items-center justify-between shadow-sm animate-fadeIn">
          <div className="flex items-center gap-2">
            <span className="text-sm">✨</span>
            <span className="font-medium">{prSyncMsg}</span>
          </div>
          <button onClick={onDismissSyncMsg} className="text-slate-400 hover:text-white text-xs font-bold px-1.5 cursor-pointer">✕</button>
        </div>
      )}

      {loadingPrs ? (
        <div className="py-16 text-center text-slate-400">
          Loading Pull Requests from database...
        </div>
      ) : incidentPrs.length === 0 ? (
        <div className="py-16 text-center text-slate-400 space-y-3 bg-slate-950/40 border border-slate-800 rounded-xl p-8">
          <div className="text-3xl">🚀</div>
          <div className="text-sm font-semibold text-slate-200">No Pull Requests Raised Yet</div>
          <p className="text-xs text-slate-400 max-w-sm mx-auto">
            You can generate an AI review using Google Gemini and raise a Pull Request with the proposed fix.
          </p>
          <button
            type="button"
            onClick={onOpenPrEditor}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition cursor-pointer"
          >
            Create First Pull Request
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900/80 text-slate-400 text-[11px] font-mono">
                  <th className="py-2.5 px-4">PR #</th>
                  <th className="py-2.5 px-4">TITLE</th>
                  <th className="py-2.5 px-4">BRANCH</th>
                  <th className="py-2.5 px-4">STATUS</th>
                  <th className="py-2.5 px-4">CREATED AT</th>
                  <th className="py-2.5 px-4 text-right">GITHUB LINK</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-850">
                {incidentPrs.map((pr) => (
                  <tr key={pr.id} className="hover:bg-slate-900/60 transition">
                    <td className="py-3 px-4 font-mono font-bold text-white">
                      #{pr.pr_number}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-200">
                      {pr.pr_title}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                      <code>{pr.branch_name}</code>
                    </td>
                    <td className="py-3 px-4">
                      {getPrStatusBadge(pr.status)}
                    </td>
                    <td className="py-3 px-4 text-[11px] text-slate-400 font-mono">
                      <div>{new Date(pr.created_at).toLocaleDateString()}</div>
                      <div className="text-slate-500 text-[10px]">{new Date(pr.created_at).toLocaleTimeString()}</div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <a
                        href={pr.pr_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-600/40 text-[11px] font-semibold transition"
                      >
                        <span>View PR</span>
                        <span>↗</span>
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="text-[11px] text-slate-500 flex items-center justify-between px-1">
            <span>Database Table: <strong>incident_tracker.incident_pull_requests</strong></span>
            <span>Linked via Foreign Key: <code>incident_id = {incident.id}</code></span>
          </div>
        </div>
      )}
    </div>
  );
}

export default PullRequestsTab;
