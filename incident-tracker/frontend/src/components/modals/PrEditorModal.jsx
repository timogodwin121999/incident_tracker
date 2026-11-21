import React from 'react';

export function PrEditorModal({
  isOpen,
  onClose,
  incident,
  codeData,
  prCode,
  setPrCode,
  prTitle,
  setPrTitle,
  prBranch,
  setPrBranch,
  prDiffView,
  setPrDiffView,
  raisingPr,
  prError,
  prResult,
  handleCreatePr,
  calculateLineChanges
}) {
  if (!isOpen || !incident) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] bg-slate-900 border border-slate-700/80 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-800 bg-slate-950 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="text-lg">🛠️</span>
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <span>Raise GitHub Pull Request</span>
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-400 text-[10px] font-mono border border-emerald-500/30">
                  Target: INC-{incident.id}
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Review and edit the proposed fix before committing to GitHub repository.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 text-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs flex-1">
          {/* Target File & Target Line Banner */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-950/80 border border-slate-800 rounded-xl">
            <div className="flex items-center gap-2">
              <span className="text-slate-400 text-xs font-semibold">Target File:</span>
              <code className="text-sky-300 font-mono text-xs">{codeData?.repoPath || 'Application Source'}</code>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-400 text-xs font-semibold">Incident Target Line:</span>
              <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono text-xs font-bold border border-rose-500/40">
                #{codeData?.targetLine || 1}
              </span>
            </div>
          </div>

          {/* Form Fields: PR Title & Branch */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-300 text-[11px] font-semibold mb-1">
                PR Title
              </label>
              <input
                type="text"
                value={prTitle}
                onChange={(e) => setPrTitle(e.target.value)}
                placeholder="e.g. fix(auth): resolve JWT signature verification error"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 text-[11px] font-semibold mb-1">
                New Branch Name
              </label>
              <input
                type="text"
                value={prBranch}
                onChange={(e) => setPrBranch(e.target.value)}
                placeholder="e.g. fix/inc-5-delete-issue"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 font-mono"
              />
            </div>
          </div>

          {/* Editor Mode Header */}
          <div className="flex items-center justify-between pt-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-300 text-xs">
                Proposed File Content (Editable):
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                {calculateLineChanges() ? `${calculateLineChanges()} lines modified` : 'No edits'}
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setPrDiffView('editor')}
                className={`px-2.5 py-1 rounded font-medium transition cursor-pointer ${
                  prDiffView === 'editor'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                Code Editor
              </button>
              <button
                type="button"
                onClick={() => setPrDiffView('preview')}
                className={`px-2.5 py-1 rounded font-medium transition cursor-pointer ${
                  prDiffView === 'preview'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                Side-by-Side Diff
              </button>
            </div>
          </div>

          {/* Editor / Diff Container */}
          {prDiffView === 'editor' ? (
            <div className="rounded-xl border border-slate-700 bg-slate-950 overflow-hidden shadow-inner">
              <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 text-[10px] font-mono text-slate-400 flex items-center justify-between">
                <span>Editing full file for commit</span>
                <span className="text-emerald-400">Lines: {prCode.split('\n').length}</span>
              </div>
              <textarea
                value={prCode}
                onChange={(e) => setPrCode(e.target.value)}
                rows={16}
                spellCheck="false"
                className="w-full p-3 bg-transparent text-slate-100 font-mono text-xs leading-relaxed focus:outline-none resize-y"
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] font-mono">
              <div className="rounded-xl border border-rose-900/40 bg-slate-950 overflow-hidden">
                <div className="px-3 py-1.5 bg-rose-950/40 border-b border-rose-900/50 text-rose-300 font-semibold flex items-center justify-between">
                  <span>Current File in Repository (Target Line #{codeData?.targetLine})</span>
                  <span>{codeData?.fullContent?.split('\n').length || 0} lines</span>
                </div>
                <div className="p-3 max-h-96 overflow-y-auto leading-relaxed text-slate-300">
                  <pre>{codeData?.fullContent}</pre>
                </div>
              </div>
              <div className="rounded-xl border border-emerald-900/40 bg-slate-950 overflow-hidden">
                <div className="px-3 py-1.5 bg-emerald-950/40 border-b border-emerald-900/50 text-emerald-300 font-semibold flex items-center justify-between">
                  <span>Proposed Fix (To Be Committed)</span>
                  <span>{prCode.split('\n').length} lines</span>
                </div>
                <div className="p-3 max-h-96 overflow-y-auto leading-relaxed text-slate-100">
                  <pre>{prCode}</pre>
                </div>
              </div>
            </div>
          )}

          {/* PR Result / Success Banner */}
          {prResult && (
            <div className="p-4 bg-emerald-950/50 border border-emerald-800 rounded-xl space-y-2">
              <div className="text-emerald-300 font-bold text-xs flex items-center gap-2">
                <span>🎉 Pull Request #{prResult.prNumber} Successfully Created!</span>
              </div>
              <div className="text-slate-300 text-xs">
                Branch: <code className="text-emerald-400">{prResult.branch}</code>
              </div>
              <div>
                <a
                  href={prResult.prUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold"
                >
                  <span>View PR on GitHub</span>
                  <span>↗</span>
                </a>
              </div>
            </div>
          )}

          {/* PR Error Banner */}
          {prError && (
            <div className="p-3 bg-rose-950/40 border border-rose-900/60 rounded-xl text-rose-300 text-xs space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <span>⚠️ Failed to create Pull Request</span>
              </div>
              <div className="font-mono text-[11px] text-rose-400">{prError}</div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleCreatePr}
            disabled={raisingPr || !prCode.trim() || !prTitle.trim()}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-95 text-white font-semibold transition disabled:opacity-50 flex items-center gap-2 shadow-lg cursor-pointer"
          >
            {raisingPr && <span className="w-2 h-2 rounded-full bg-white animate-ping"></span>}
            <span>{raisingPr ? 'Committing & Raising PR...' : 'Commit & Raise PR'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default PrEditorModal;
