import React from 'react';

export function renderInlineFormatting(str) {
  if (!str) return '';
  const tokens = str.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((token, i) => {
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code key={i} className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 font-mono text-[11px] border border-slate-700/60">
          {token.slice(1, -1)}
        </code>
      );
    }
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-100">
          {token.slice(2, -2)}
        </strong>
      );
    }
    return token;
  });
}

export function MarkdownRenderer({ text }) {
  if (!text) return null;
  const parts = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-3 leading-relaxed text-xs">
      {parts.map((part, pIdx) => {
        if (part.startsWith('```')) {
          const match = part.match(/^```([a-zA-Z0-9_\-]+)?\n([\s\S]*?)```$/);
          const lang = match ? match[1] || 'code' : 'code';
          const code = match ? match[2] : part.slice(3, -3);

          return (
            <div key={pIdx} className="my-2 rounded-xl overflow-hidden border border-slate-800 bg-slate-950 shadow-inner">
              <div className="px-3.5 py-1.5 bg-slate-900 border-b border-slate-800 text-[10px] font-mono text-slate-400 flex items-center justify-between">
                <span>{lang}</span>
                <span className="text-slate-500">{code.split('\n').length} lines</span>
              </div>
              <pre className="p-3 text-[11px] font-mono text-slate-200 overflow-x-auto leading-normal">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        const lines = part.split('\n');
        return (
          <div key={pIdx} className="space-y-1.5">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={lIdx} className="h-1" />;

              if (trimmed.startsWith('### ')) {
                return (
                  <h4 key={lIdx} className="text-xs font-bold text-amber-300 mt-3 mb-1 flex items-center gap-1.5">
                    {renderInlineFormatting(trimmed.slice(4))}
                  </h4>
                );
              }
              if (trimmed.startsWith('## ')) {
                return (
                  <h3 key={lIdx} className="text-sm font-bold text-sky-300 mt-4 mb-1.5 pb-1 border-b border-slate-800 flex items-center gap-1.5">
                    {renderInlineFormatting(trimmed.slice(3))}
                  </h3>
                );
              }
              if (trimmed.startsWith('# ')) {
                return (
                  <h2 key={lIdx} className="text-base font-extrabold text-white mt-4 mb-2">
                    {renderInlineFormatting(trimmed.slice(2))}
                  </h2>
                );
              }

              if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
                return (
                  <div key={lIdx} className="flex items-start gap-2 ml-2 text-slate-300">
                    <span className="text-amber-400 text-sm leading-none">•</span>
                    <div>{renderInlineFormatting(trimmed.slice(2))}</div>
                  </div>
                );
              }

              if (/^\d+\.\s/.test(trimmed)) {
                const numMatch = trimmed.match(/^(\d+\.)\s(.*)/);
                return (
                  <div key={lIdx} className="flex items-start gap-2 ml-2 text-slate-300">
                    <span className="font-mono text-amber-400 font-semibold">{numMatch[1]}</span>
                    <div>{renderInlineFormatting(numMatch[2])}</div>
                  </div>
                );
              }

              return (
                <p key={lIdx} className="text-slate-300">
                  {renderInlineFormatting(line)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

export default MarkdownRenderer;
