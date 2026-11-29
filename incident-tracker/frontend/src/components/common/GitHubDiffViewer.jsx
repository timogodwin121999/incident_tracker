import React, { useMemo, useState, useRef, useEffect } from 'react';

/**
 * Computes line-by-line Myers/LCS diff between oldText and newText (CRLF-safe)
 */
function computeDiff(oldText = '', newText = '') {
  const oldLines = (oldText || '').replace(/\r\n/g, '\n').split('\n');
  const newLines = (newText || '').replace(/\r\n/g, '\n').split('\n');

  // Fast prefix match
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  // Fast suffix match
  let suffix = 0;
  while (
    suffix < (oldLines.length - prefix) &&
    suffix < (newLines.length - prefix) &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);

  const dp = Array.from({ length: midOld.length + 1 }, () => new Int32Array(midNew.length + 1));
  for (let i = 0; i < midOld.length; i++) {
    for (let j = 0; j < midNew.length; j++) {
      if (midOld[i] === midNew[j]) {
        dp[i + 1][j + 1] = dp[i][j] + 1;
      } else {
        dp[i + 1][j + 1] = Math.max(dp[i][j + 1], dp[i + 1][j]);
      }
    }
  }

  const midOps = [];
  let i = midOld.length;
  let j = midNew.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && midOld[i - 1] === midNew[j - 1]) {
      midOps.push({ type: 'equal', oldLine: midOld[i - 1], newLine: midNew[j - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      midOps.push({ type: 'insert', newLine: midNew[j - 1] });
      j--;
    } else {
      midOps.push({ type: 'delete', oldLine: midOld[i - 1] });
      i--;
    }
  }
  midOps.reverse();

  const allOps = [];
  for (let p = 0; p < prefix; p++) allOps.push({ type: 'equal', oldLine: oldLines[p], newLine: oldLines[p] });
  allOps.push(...midOps);
  for (let s = oldLines.length - suffix; s < oldLines.length; s++) {
    allOps.push({ type: 'equal', oldLine: oldLines[s], newLine: oldLines[s] });
  }

  const splitRows = [];
  const unifiedRows = [];
  const splitHunks = [];
  const unifiedHunks = [];
  let oldLineNum = 1;
  let newLineNum = 1;
  let addedCount = 0;
  let removedCount = 0;

  let idx = 0;
  while (idx < allOps.length) {
    const op = allOps[idx];
    if (op.type === 'equal') {
      splitRows.push({
        type: 'equal',
        left: { lineNum: oldLineNum, content: op.oldLine, type: 'equal' },
        right: { lineNum: newLineNum, content: op.newLine, type: 'equal' }
      });
      unifiedRows.push({
        type: 'equal',
        oldLineNum: oldLineNum++,
        newLineNum: newLineNum++,
        content: op.oldLine,
        sign: ' '
      });
      idx++;
    } else {
      const splitHunkStart = splitRows.length;
      const unifiedHunkStart = unifiedRows.length;
      let firstHunkLine = oldLineNum;

      const deletes = [];
      const inserts = [];
      while (idx < allOps.length && (allOps[idx].type === 'delete' || allOps[idx].type === 'insert')) {
        if (allOps[idx].type === 'delete') {
          deletes.push({ lineNum: oldLineNum++, content: allOps[idx].oldLine, type: 'delete' });
          unifiedRows.push({
            type: 'delete',
            oldLineNum: oldLineNum - 1,
            newLineNum: null,
            content: allOps[idx].oldLine,
            sign: '-'
          });
          removedCount++;
        } else {
          inserts.push({ lineNum: newLineNum++, content: allOps[idx].newLine, type: 'insert' });
          unifiedRows.push({
            type: 'insert',
            oldLineNum: null,
            newLineNum: newLineNum - 1,
            content: allOps[idx].newLine,
            sign: '+'
          });
          addedCount++;
        }
        idx++;
      }

      const maxLen = Math.max(deletes.length, inserts.length);
      for (let k = 0; k < maxLen; k++) {
        splitRows.push({
          type: 'modify',
          left: deletes[k] || { lineNum: null, content: '', type: 'empty' },
          right: inserts[k] || { lineNum: null, content: '', type: 'empty' }
        });
      }

      splitHunks.push({ rowIndex: splitHunkStart, lineNum: firstHunkLine });
      unifiedHunks.push({ rowIndex: unifiedHunkStart, lineNum: firstHunkLine });
    }
  }

  return { splitRows, unifiedRows, splitHunks, unifiedHunks, addedCount, removedCount };
}

export function GitHubDiffViewer({ oldText, newText, fileName, targetLine }) {
  const [diffMode, setDiffMode] = useState('split'); // 'split' | 'unified'
  const [activeHunkCursor, setActiveHunkCursor] = useState(0);
  const rowRefs = useRef({});

  const { splitRows, unifiedRows, splitHunks, unifiedHunks, addedCount, removedCount } = useMemo(() => {
    return computeDiff(oldText || '', newText || '');
  }, [oldText, newText]);

  const activeHunks = diffMode === 'split' ? splitHunks : unifiedHunks;

  const targetRowIndex = useMemo(() => {
    if (!targetLine) return -1;
    if (diffMode === 'split') {
      return splitRows.findIndex(r => r.left?.lineNum === targetLine || r.right?.lineNum === targetLine);
    }
    return unifiedRows.findIndex(r => r.oldLineNum === targetLine || r.newLineNum === targetLine);
  }, [diffMode, splitRows, unifiedRows, targetLine]);

  const scrollToRow = (rowIndex) => {
    const el = rowRefs.current[rowIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  // Automatically jump straight to the first change (or target line) when opening diff view
  useEffect(() => {
    setActiveHunkCursor(0);
    const timer = setTimeout(() => {
      if (activeHunks.length > 0) {
        scrollToRow(activeHunks[0].rowIndex);
      } else if (targetRowIndex !== -1) {
        scrollToRow(targetRowIndex);
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [oldText, newText, diffMode]);

  const handlePrevChange = () => {
    if (activeHunks.length === 0) {
      if (targetRowIndex !== -1) scrollToRow(targetRowIndex);
      return;
    }
    const nextCursor = (activeHunkCursor - 1 + activeHunks.length) % activeHunks.length;
    setActiveHunkCursor(nextCursor);
    scrollToRow(activeHunks[nextCursor].rowIndex);
  };

  const handleNextChange = () => {
    if (activeHunks.length === 0) {
      if (targetRowIndex !== -1) scrollToRow(targetRowIndex);
      return;
    }
    const nextCursor = (activeHunkCursor + 1) % activeHunks.length;
    setActiveHunkCursor(nextCursor);
    scrollToRow(activeHunks[nextCursor].rowIndex);
  };

  const handleJumpToTargetLine = () => {
    if (targetRowIndex !== -1) {
      scrollToRow(targetRowIndex);
    } else if (activeHunks.length > 0) {
      scrollToRow(activeHunks[0].rowIndex);
    }
  };

  const currentHunk = activeHunks[activeHunkCursor] || null;

  return (
    <div className="rounded-xl border border-slate-700/80 bg-slate-950 overflow-hidden shadow-2xl flex flex-col text-xs font-mono">
      {/* GitHub Diff Top Header */}
      <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 select-none">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-slate-200 font-semibold font-mono text-xs">
            <span className="text-slate-400">📄</span>
            <span>{fileName || 'Modified File'}</span>
          </div>

          {/* GitHub Stats Pills */}
          <div className="flex items-center gap-1.5 text-[11px]">
            <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 font-semibold font-mono">
              +{addedCount}
            </span>
            <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 font-semibold font-mono">
              -{removedCount}
            </span>
            {targetLine && (
              <button
                type="button"
                onClick={handleJumpToTargetLine}
                className="px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-[10px] transition cursor-pointer"
                title={`Jump directly to Target Line #${targetLine}`}
              >
                🎯 Target Line: #{targetLine}
              </button>
            )}
          </div>
        </div>

        {/* Navigation Arrows & View Mode Controls (Split vs Unified) */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Left / Right Arrow Change & Line Jumper */}
          <div className="inline-flex items-center rounded-lg bg-slate-800/90 border border-slate-700 overflow-hidden">
            <button
              type="button"
              onClick={handlePrevChange}
              disabled={activeHunks.length === 0 && targetRowIndex === -1}
              className="px-2.5 py-1 hover:bg-slate-700 text-slate-200 disabled:opacity-40 text-xs font-bold transition cursor-pointer border-r border-slate-700"
              title="Previous modified line / jump to line"
            >
              ←
            </button>
            <button
              type="button"
              onClick={() => (currentHunk ? scrollToRow(currentHunk.rowIndex) : handleJumpToTargetLine())}
              className="px-2.5 py-1 text-[11px] text-amber-300 hover:bg-slate-700/70 transition cursor-pointer font-mono"
              title="Jump directly to highlighted change line"
            >
              {activeHunks.length > 0
                ? `Fix ${activeHunkCursor + 1}/${activeHunks.length} · Line #${currentHunk?.lineNum}`
                : targetLine
                ? `Line #${targetLine}`
                : 'No Diff'}
            </button>
            <button
              type="button"
              onClick={handleNextChange}
              disabled={activeHunks.length === 0 && targetRowIndex === -1}
              className="px-2.5 py-1 hover:bg-slate-700 text-slate-200 disabled:opacity-40 text-xs font-bold transition cursor-pointer border-l border-slate-700"
              title="Next modified line / jump to line"
            >
              →
            </button>
          </div>

          <div className="inline-flex rounded-lg p-0.5 bg-slate-800/90 border border-slate-700">
            <button
              type="button"
              onClick={() => setDiffMode('split')}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition cursor-pointer ${
                diffMode === 'split' ? 'bg-slate-700 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Split (Side-by-Side)
            </button>
            <button
              type="button"
              onClick={() => setDiffMode('unified')}
              className={`px-2.5 py-1 rounded text-[11px] font-medium transition cursor-pointer ${
                diffMode === 'unified' ? 'bg-slate-700 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Unified
            </button>
          </div>
        </div>
      </div>

      {/* Main Diff Content */}
      <div className="max-h-[520px] overflow-auto bg-slate-950 font-mono text-[11px] leading-relaxed">
        {diffMode === 'split' ? (
          /* Side-by-Side View */
          <div className="min-w-[960px]">
            {/* Column Headers */}
            <div className="grid grid-cols-2 bg-slate-900/95 border-b border-slate-800 text-[10px] uppercase font-bold text-slate-400 sticky top-0 z-10 shadow-sm">
              <div className="px-4 py-1.5 border-r border-slate-800 flex items-center justify-between text-rose-300">
                <span>Original (Old Code in GitHub)</span>
                <span className="font-mono text-slate-500 font-normal">Removed lines in red</span>
              </div>
              <div className="px-4 py-1.5 flex items-center justify-between text-emerald-300">
                <span>Proposed Fix (New Code for PR)</span>
                <span className="font-mono text-slate-500 font-normal">Added lines in green</span>
              </div>
            </div>

            {/* Split Diff Rows */}
            {splitRows.map((row, idx) => {
              const left = row.left;
              const right = row.right;
              const isChangedRow = row.type === 'modify';
              const isTargetRow = idx === targetRowIndex;

              const leftBg =
                left.type === 'delete'
                  ? 'bg-rose-950/55 text-rose-200'
                  : left.type === 'empty'
                  ? 'bg-slate-900/60'
                  : 'text-slate-300 hover:bg-slate-900/40';

              const rightBg =
                right.type === 'insert'
                  ? 'bg-emerald-950/55 text-emerald-200'
                  : right.type === 'empty'
                  ? 'bg-slate-900/60'
                  : 'text-slate-300 hover:bg-slate-900/40';

              return (
                <div
                  key={idx}
                  ref={(el) => {
                    if (isChangedRow || isTargetRow) {
                      rowRefs.current[idx] = el;
                    }
                  }}
                  className={`grid grid-cols-2 border-b border-slate-900/60 font-mono ${
                    isTargetRow && !isChangedRow ? 'ring-1 ring-inset ring-amber-500/40 bg-amber-950/15' : ''
                  }`}
                >
                  {/* Left Column (Old) */}
                  <div className={`flex items-start border-r border-slate-800/80 ${leftBg} transition-colors overflow-x-auto`}>
                    <div className="w-12 shrink-0 pr-2 py-0.5 text-right text-[10px] text-slate-500 select-none bg-slate-950/50">
                      {left.lineNum || ''}
                    </div>
                    <div className="w-5 shrink-0 text-center py-0.5 select-none font-bold text-rose-400">
                      {left.type === 'delete' ? '-' : ' '}
                    </div>
                    <div className="flex-1 py-0.5 pr-3 whitespace-pre">
                      {left.content}
                    </div>
                  </div>

                  {/* Right Column (New) */}
                  <div className={`flex items-start ${rightBg} transition-colors overflow-x-auto`}>
                    <div className="w-12 shrink-0 pr-2 py-0.5 text-right text-[10px] text-slate-500 select-none bg-slate-950/50">
                      {right.lineNum || ''}
                    </div>
                    <div className="w-5 shrink-0 text-center py-0.5 select-none font-bold text-emerald-400">
                      {right.type === 'insert' ? '+' : ' '}
                    </div>
                    <div className="flex-1 py-0.5 pr-3 whitespace-pre">
                      {right.content}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Unified View */
          <div className="min-w-[700px]">
            {/* Column Header */}
            <div className="flex bg-slate-900/95 border-b border-slate-800 text-[10px] uppercase font-bold text-slate-400 sticky top-0 z-10 px-4 py-1.5 shadow-sm">
              <span className="w-12 text-right pr-2">Old</span>
              <span className="w-12 text-right pr-2">New</span>
              <span className="w-6 text-center">+/-</span>
              <span className="flex-1 pl-2">Line Content</span>
            </div>

            {/* Unified Rows */}
            {unifiedRows.map((row, idx) => {
              const isChangedRow = row.type !== 'equal';
              const isTargetRow = idx === targetRowIndex;

              const rowBg =
                row.type === 'delete'
                  ? 'bg-rose-950/55 text-rose-200'
                  : row.type === 'insert'
                  ? 'bg-emerald-950/55 text-emerald-200'
                  : 'text-slate-300 hover:bg-slate-900/40';

              const signColor =
                row.type === 'delete'
                  ? 'text-rose-400 font-bold'
                  : row.type === 'insert'
                  ? 'text-emerald-400 font-bold'
                  : 'text-slate-600';

              return (
                <div
                  key={idx}
                  ref={(el) => {
                    if (isChangedRow || isTargetRow) {
                      rowRefs.current[idx] = el;
                    }
                  }}
                  className={`flex items-start border-b border-slate-900/60 ${rowBg} transition-colors ${
                    isTargetRow && !isChangedRow ? 'ring-1 ring-inset ring-amber-500/40 bg-amber-950/15' : ''
                  }`}
                >
                  <div className="w-12 shrink-0 pr-2 py-0.5 text-right text-[10px] text-slate-500 select-none bg-slate-950/50">
                    {row.oldLineNum || ''}
                  </div>
                  <div className="w-12 shrink-0 pr-2 py-0.5 text-right text-[10px] text-slate-500 select-none bg-slate-950/50">
                    {row.newLineNum || ''}
                  </div>
                  <div className={`w-6 shrink-0 text-center py-0.5 select-none ${signColor}`}>
                    {row.sign}
                  </div>
                  <div className="flex-1 py-0.5 pr-3 whitespace-pre overflow-x-auto">
                    {row.content}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Diff Footer Legend */}
      <div className="px-4 py-2 bg-slate-900/80 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400 select-none">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-rose-500/30 border border-rose-500"></span>
            <span>Removed from original</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded bg-emerald-500/30 border border-emerald-500"></span>
            <span>Added in proposed fix</span>
          </div>
        </div>
        <div>
          Showing {diffMode === 'split' ? splitRows.length : unifiedRows.length} lines total
        </div>
      </div>
    </div>
  );
}

export default GitHubDiffViewer;
