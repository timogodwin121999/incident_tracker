import React, { useState } from 'react';

export function GitHubCodeTab({
  codeData,
  loadingCode,
  incident
}) {
  const [showFullCode, setShowFullCode] = useState(false);

  if (loadingCode) {
    return (
      <div className="py-20 text-center text-slate-400 space-y-3">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-purple-500"></div>
        <div className="text-xs font-mono">Fetching source code from GitHub API...</div>
      </div>
    );
  }

  if (!codeData || !codeData.success) {
    return (
      <div className="py-12 text-center text-slate-400 space-y-3 bg-slate-950/60 border border-slate-800 rounded-xl p-6">
        <div className="text-amber-400 text-sm font-semibold">Source File Unavailable</div>
        <p className="text-xs text-slate-400 max-w-md mx-auto">
          {codeData?.error || 'Could not parse a GitHub repository path from this stack trace.'}
        </p>
        {codeData?.githubUrl && (
          <a
            href={codeData.githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-mono"
          >
            <span>Open on GitHub</span>
            <span>↗</span>
          </a>
        )}
      </div>
    );
  }

  const safeSnippetLines = Array.isArray(codeData.snippetLines)
    ? codeData.snippetLines
    : (Array.isArray(codeData.lines) ? codeData.lines : []);

  const linesToRender = showFullCode && codeData.fullContent
    ? codeData.fullContent.split('\n').map((code, idx) => ({
        lineNumber: idx + 1,
        code,
        isErrorLine: (idx + 1) === codeData.targetLine
      }))
    : safeSnippetLines;

  return (
    <div className="space-y-4">
      {/* File & Repository Metadata Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-950/80 border border-slate-800 rounded-xl">
        <div className="flex items-center gap-2 text-xs font-mono">
          <span className="text-purple-400 font-bold">📄 {codeData.repoPath || codeData.filePath}</span>
          <span className="text-slate-500">@</span>
          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px]">{codeData.branch}</span>
          <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 text-[10px] font-bold border border-rose-500/30">
            Error Line: {codeData.targetLine}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowFullCode(!showFullCode)}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] border border-slate-700 font-mono transition"
          >
            {showFullCode ? 'Show Context View (±15 lines)' : `Show Full File (${codeData.totalLines} lines)`}
          </button>
          <a
            href={codeData.githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-semibold transition"
          >
            <span>Open on GitHub</span>
            <span>↗</span>
          </a>
        </div>
      </div>

      {/* Code Viewer */}
      <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden shadow-2xl font-mono text-xs">
        <div className="px-4 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
          <span>Viewing: {showFullCode ? 'Entire file' : `Lines ${codeData.startLine} to ${codeData.endLine}`}</span>
          <span className="text-slate-500">Incident Target Line: #{codeData.targetLine}</span>
        </div>

        <div className="overflow-x-auto max-h-[60vh] p-2">
          <table className="w-full border-collapse">
            <tbody>
              {linesToRender.map((line) => {
                const isTarget = line.isErrorLine;
                return (
                  <React.Fragment key={line.lineNumber}>
                    {isTarget && (
                      <tr className="bg-rose-500/20 border-y border-rose-500/50">
                        <td colSpan={2} className="py-1 px-4 text-rose-300 text-[11px] font-bold">
                          ⚠️ ERROR LOCATION (Line {line.lineNumber}): {incident.message || incident.error_message || 'Incident Exception'}
                        </td>
                      </tr>
                    )}
                    <tr className={`transition ${
                      isTarget
                        ? 'bg-rose-500/25 text-rose-100 font-semibold'
                        : 'hover:bg-slate-900/50 text-slate-300'
                    }`}>
                      <td className={`py-0.5 px-3 select-none text-right w-12 font-mono text-[11px] border-r border-slate-800 ${
                        isTarget ? 'text-rose-400 font-bold bg-rose-500/20' : 'text-slate-600'
                      }`}>
                        {line.lineNumber}
                      </td>
                      <td className="py-0.5 px-4 font-mono text-[11px] whitespace-pre overflow-x-visible">
                        {line.code || ' '}
                      </td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default GitHubCodeTab;
