import React, { useState } from 'react';
import { getMethodBadge } from '../common/Badges.jsx';

export function OverviewTab({
  incident,
  parsedLocation,
  copyToClipboard,
  copiedKey,
  emails = [],
  loadingEmails = false,
  sendingEmail = false,
  emailAlertMsg = null,
  onSendEmailAlert,
  onRefreshEmails,
  onNavigateToEmails
}) {
  const [showRawLog, setShowRawLog] = useState(false);

  // Inferred or stored route
  const displayRoute = incident.url_path || 'Simulated / Internal';

  return (
    <div className="space-y-5">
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
              href={`https://github.com/timogodwin121999/incident_tracker/blob/feature/gemini-incident-pipeline/${parsedLocation.repoPath}#L${parsedLocation.lineNumber}`}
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
            <span className="text-slate-400 text-xs block mb-1">HTTP Method & Route:</span>
            <div className="flex items-center gap-2 flex-wrap">
              {getMethodBadge(incident.http_method)}
              <span className="font-mono text-xs px-2.5 py-1 rounded bg-slate-900 text-sky-300 border border-slate-800 font-semibold break-all">
                {displayRoute}
              </span>
            </div>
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
                className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 rounded text-[11px] border border-slate-700 transition cursor-pointer"
              >
                {copiedKey === 'corrId' ? '✓ Copied' : 'Copy'}
              </button>
            </div>
          </div>
          <div>
            <span className="text-slate-400 text-xs block mb-1">Log Event Timestamp:</span>
            <div className="font-mono text-slate-200 text-xs">
              {incident.date_time ? new Date(incident.date_time).toLocaleString() : 'N/A'}
            </div>
          </div>
          <div>
            <span className="text-slate-400 text-xs block mb-1">First Detected by Auto-Scanner:</span>
            <div className="font-mono text-slate-400 text-xs">
              {incident.created_at ? new Date(incident.created_at).toLocaleString() : 'N/A'}
            </div>
          </div>
        </div>
      </div>

      {/* Dispatched Email Notifications Summary Banner linking to Top Tab */}
      <div className="bg-slate-950/80 border border-blue-900/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-lg">
            📧
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-200 text-xs">Dispatched Email Notifications</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">
                {emails.length} Alert{emails.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="text-slate-400 text-[11px] mt-0.5">
              {emails.length > 0
                ? `Last sent to ${emails[0].recipient} (${emails[0].status}) at ${new Date(emails[0].sent_at).toLocaleTimeString()}`
                : 'No alert emails dispatched yet for this incident.'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onSendEmailAlert && (
            <button
              type="button"
              onClick={() => onSendEmailAlert(incident.id)}
              disabled={sendingEmail}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 rounded-lg text-xs font-semibold border border-slate-700 transition cursor-pointer disabled:opacity-50"
            >
              {sendingEmail ? '⏳ Sending...' : '📨 Quick Resend'}
            </button>
          )}

          {onNavigateToEmails && (
            <button
              type="button"
              onClick={onNavigateToEmails}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 active:scale-95 text-white rounded-lg text-xs font-bold shadow-md transition flex items-center gap-1 cursor-pointer"
            >
              <span>View Dispatched Emails Tab</span>
              <span>&rarr;</span>
            </button>
          )}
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
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] border border-slate-700 cursor-pointer"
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
