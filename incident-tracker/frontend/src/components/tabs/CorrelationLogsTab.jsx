import React, { useState } from 'react';
import { getLogLevelBadge, getMethodBadge } from '../common/Badges.jsx';

export function CorrelationLogsTab({
  correlationLogs,
  loadingLogs,
  correlationId
}) {
  const [expandedLogId, setExpandedLogId] = useState(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-950/80 border border-slate-800 rounded-xl">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-300 text-xs">Correlation Timeline for:</span>
          <code className="text-sky-400 font-mono text-xs">{correlationId}</code>
        </div>
        <span className="text-slate-400 text-xs">
          Total Logs in Lifecycle: <strong className="text-white">{correlationLogs.length}</strong>
        </span>
      </div>

      {loadingLogs ? (
        <div className="py-16 text-center text-slate-400 text-xs">
          Loading lifecycle logs from Elasticsearch...
        </div>
      ) : correlationLogs.length === 0 ? (
        <div className="py-16 text-center text-slate-400 text-xs">
          No correlated logs found for this Request ID in Elasticsearch.
        </div>
      ) : (
        <div className="space-y-2">
          {correlationLogs.map((log, idx) => (
            <div
              key={log.id || idx}
              className={`p-3.5 rounded-xl border transition cursor-pointer ${
                log.level === 'error' || log.level === 'fatal'
                  ? 'bg-rose-950/20 border-rose-900/40 hover:bg-rose-950/30'
                  : 'bg-slate-950/60 border-slate-800 hover:bg-slate-900/60'
              }`}
              onClick={() => setExpandedLogId(expandedLogId === (log.id || idx) ? null : (log.id || idx))}
            >
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-mono text-[10px]">#{idx + 1}</span>
                  {getLogLevelBadge(log.level)}
                  {log.method && getMethodBadge(log.method)}
                  <span className="font-mono text-slate-400 text-[11px]">
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-400 font-mono">
                  {log.statusCode && <span>Status: {log.statusCode}</span>}
                  {log.durationMs && <span>{log.durationMs}ms</span>}
                  <span className="text-slate-500">{expandedLogId === (log.id || idx) ? '▲ Hide' : '▼ Expand'}</span>
                </div>
              </div>

              <div className="font-mono text-xs text-slate-200 break-words leading-relaxed">
                {log.message}
              </div>

              {expandedLogId === (log.id || idx) && (
                <div className="mt-3 p-3 bg-slate-950 rounded-lg border border-slate-800 overflow-x-auto text-[11px]">
                  <pre className="font-mono text-slate-300">
                    {JSON.stringify(log.raw, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default CorrelationLogsTab;
