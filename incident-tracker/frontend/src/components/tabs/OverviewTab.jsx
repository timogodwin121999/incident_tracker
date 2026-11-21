import React, { useState } from 'react';
import { getMethodBadge } from '../common/Badges.jsx';

export function OverviewTab({
  incident,
  parsedLocation,
  copyToClipboard,
  copiedKey
}) {
  const [showRawLog, setShowRawLog] = useState(false);

  return (
    <div className="space-y-4">
      {/* Error Message banner */}
      <div className="bg-rose-950/30 border border-rose-900/40 p-4 rounded-xl shadow-inner">
        <div className="text-slate-400 font-semibold mb-1 text-xs">Error Message:</div>
        <div className="text-rose-200 font-mono text-xs whitespace-pre-wrap leading-relaxed">
          {incident.error_message || incident.message}
        </div>
      </div>

      {/* Parsed GitHub Source Location */}
      {parsedLocation && (
        <div className="bg-slate-950/80 border border-sky-800/40 p-4 rounded-xl shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="text-xs font-semibold text-sky-400 flex items-center gap-1.5">
              <span>📍 Identified Source Code Location</span>
            </span>
            <a
              href={`https://github.com/timogodwin121999/incident_tracker/blob/main/${parsedLocation.repoPath}#L${parsedLocation.lineNumber}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[11px] text-sky-400 hover:text-sky-300 underline font-mono flex items-center gap-1"
            >
              <span>View file on GitHub</span>
              <span>↗</span>
            </a>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
            <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800">
              <span className="text-slate-500 block text-[10px]">FILE:</span>
              <span className="text-slate-200 break-all">{parsedLocation.repoPath}</span>
            </div>
            <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800">
              <span className="text-slate-500 block text-[10px]">FUNCTION:</span>
              <span className="text-slate-200">{parsedLocation.functionName || 'Global Scope'}</span>
            </div>
            <div className="bg-slate-900/80 p-2.5 rounded-lg border border-slate-800">
              <span className="text-slate-500 block text-[10px]">LINE:</span>
              <span className="text-rose-400 font-bold">Line {parsedLocation.lineNumber}</span>
            </div>
          </div>
        </div>
      )}

      {/* Grid of Details */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left Column */}
        <div className="space-y-3 bg-slate-950/60 p-4 rounded-xl border border-slate-800">
          <div>
            <span className="text-slate-400 text-xs block mb-1">HTTP Method:</span>
            <div>{getMethodBadge(incident.http_method)}</div>
          </div>
          <div>
            <span className="text-slate-400 text-xs block mb-1">Status Code:</span>
            <span className={`font-mono text-xs px-2 py-0.5 rounded font-bold ${
              (incident.status_code || 500) >= 500
                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
            }`}>
              {incident.status_code || 500}
            </span>
          </div>
          <div>
            <span className="text-slate-400 text-xs block mb-1">Service Name:</span>
            <span className="font-mono text-slate-200 text-xs">{incident.service_name || 'user-management-api'}</span>
          </div>
        </div>

        {/* Right Column */}
        <div className="space-y-3 bg-slate-950/60 p-4 rounded-xl border border-slate-800">
          <div>
            <span className="text-slate-400 text-xs block mb-1">Correlation ID:</span>
            <div className="flex items-center gap-2">
              <span className="font-mono text-slate-200 text-xs break-all select-all">
                {incident.correlation_id}
              </span>
              <button
                onClick={() => copyToClipboard(incident.correlation_id, 'corrId')}
                className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 rounded text-[11px] border border-slate-700 transition"
              >
                {copiedKey === 'corrId' ? '✓ Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <div>
            <span className="text-slate-400 text-xs block mb-1">Date & Time:</span>
            <div className="font-mono text-slate-200 text-xs">
              {new Date(incident.date_time).toLocaleString()}
            </div>
          </div>
          <div>
            <span className="text-slate-400 text-xs block mb-1">First Detected:</span>
            <div className="font-mono text-slate-400 text-xs">
              {new Date(incident.created_at).toLocaleString()}
            </div>
          </div>
        </div>
      </div>

      {/* Raw Log Collapsible */}
      <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950/50">
        <div
          className="p-3 bg-slate-900 flex items-center justify-between cursor-pointer select-none hover:bg-slate-850"
          onClick={() => setShowRawLog(!showRawLog)}
        >
          <span className="font-semibold text-slate-300 text-xs flex items-center gap-2">
            <span>{showRawLog ? '▼' : '►'}</span>
            <span>Raw Elasticsearch / Kibana Document</span>
          </span>
          <button
            onClick={(e) => {
              e.stopPropagation();
              copyToClipboard(incident.raw_log, 'rawLog');
            }}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] border border-slate-700"
          >
            {copiedKey === 'rawLog' ? '✓ Copied JSON' : 'Copy JSON'}
          </button>
        </div>

        {showRawLog && (
          <div className="p-4 overflow-x-auto max-h-80 bg-slate-950">
            <pre className="font-mono text-[11px] text-slate-300 leading-relaxed">
              {(() => {
                try {
                  return JSON.stringify(JSON.parse(incident.raw_log), null, 2);
                } catch (e) {
                  return incident.raw_log;
                }
              })()}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

export default OverviewTab;
