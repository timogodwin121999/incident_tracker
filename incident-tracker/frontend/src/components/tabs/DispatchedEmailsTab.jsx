import React from 'react';

export function DispatchedEmailsTab({
  incident,
  emails = [],
  loadingEmails = false,
  sendingEmail = false,
  emailAlertMsg = null,
  onSendEmailAlert,
  onRefreshEmails,
  copyToClipboard,
  copiedKey
}) {
  const sentCount = emails.filter(e => e.status === 'SENT').length;
  const failedCount = emails.filter(e => e.status === 'FAILED').length;

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Top Summary Bar & Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4 bg-slate-950/70 border border-slate-800 rounded-xl shadow-sm">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-base">📧</span>
            <span className="text-sm font-bold text-slate-100">
              Dispatched Email Notifications
            </span>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-slate-800 text-sky-400 border border-slate-700">
              {emails.length} Total
            </span>
          </div>
          <p className="text-slate-400 text-xs">
            Audit log of all email alerts sent via Gmail SMTP for Incident <span className="font-mono text-rose-400 font-semibold">INC-{incident.id}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {onRefreshEmails && (
            <button
              type="button"
              onClick={onRefreshEmails}
              disabled={loadingEmails}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 rounded-lg text-xs font-semibold border border-slate-700 transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="Refresh email history from database"
            >
              <span className={loadingEmails ? 'animate-spin' : ''}>🔄</span>
              <span>Refresh History</span>
            </button>
          )}

          {onSendEmailAlert && (
            <button
              type="button"
              onClick={() => onSendEmailAlert(incident.id)}
              disabled={sendingEmail}
              className="px-4 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-95 text-white rounded-lg text-xs font-bold shadow-md transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
              title="Trigger or resend alert email to configured recipients"
            >
              {sendingEmail ? (
                <>
                  <span className="animate-spin">⏳</span>
                  <span>Sending Alert...</span>
                </>
              ) : (
                <>
                  <span>📨</span>
                  <span>Resend Email Alert</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl">
          <span className="text-slate-500 text-[11px] font-semibold block uppercase">Successfully Sent</span>
          <span className="text-lg font-bold font-mono text-emerald-400">{sentCount}</span>
        </div>
        <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl">
          <span className="text-slate-500 text-[11px] font-semibold block uppercase">Failed Deliveries</span>
          <span className="text-lg font-bold font-mono text-rose-400">{failedCount}</span>
        </div>
        <div className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl">
          <span className="text-slate-500 text-[11px] font-semibold block uppercase">Target Incident</span>
          <span className="text-sm font-bold font-mono text-slate-200">
            INC-{incident.id} ({incident.http_method || 'UNKNOWN'} {incident.url_path || ''})
          </span>
        </div>
      </div>

      {/* Feedback banner */}
      {emailAlertMsg && (
        <div className="px-4 py-2.5 bg-emerald-950/60 border border-emerald-800/50 rounded-xl text-emerald-300 text-xs flex items-center justify-between shadow-sm">
          <span>{emailAlertMsg}</span>
        </div>
      )}

      {/* Table Container */}
      <div className="bg-slate-950/80 border border-slate-800 rounded-xl overflow-hidden shadow-lg">
        {loadingEmails && emails.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs animate-pulse">
            Loading email dispatch history...
          </div>
        ) : emails.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <div className="text-3xl mb-2">📭</div>
            <div className="text-slate-300 text-sm font-semibold mb-1">
              No email alerts recorded yet for INC-{incident.id}
            </div>
            <p className="text-slate-500 text-xs max-w-md mx-auto mb-4">
              Emails are sent automatically when new incidents are detected by the auto-scanner. You can also trigger an email alert now.
            </p>
            {onSendEmailAlert && (
              <button
                type="button"
                onClick={() => onSendEmailAlert(incident.id)}
                disabled={sendingEmail}
                className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold rounded-xl shadow transition cursor-pointer"
              >
                📨 Send Email Alert Now
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-900/80 border-b border-slate-800 text-[11px] text-slate-400 font-semibold uppercase tracking-wider">
                  <th className="py-3 px-4">Recipient</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Dispatched At</th>
                  <th className="py-3 px-4">Subject</th>
                  <th className="py-3 px-4">SMTP Message ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50 font-mono text-[11px]">
                {emails.map((em) => (
                  <tr key={em.id} className="hover:bg-slate-900/40 transition">
                    <td className="py-3.5 px-4 font-semibold text-slate-200">
                      {em.recipient}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        em.status === 'SENT'
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                      }`}>
                        {em.status}
                      </span>
                      {em.error_message && (
                        <div className="text-rose-400 text-[10px] mt-1 max-w-xs break-words font-sans">
                          {em.error_message}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-400 whitespace-nowrap">
                      {em.sent_at ? new Date(em.sent_at).toLocaleString() : 'N/A'}
                    </td>
                    <td className="py-3.5 px-4 text-slate-300 font-sans text-xs max-w-sm break-words">
                      {em.subject}
                    </td>
                    <td className="py-3.5 px-4 text-slate-400 max-w-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate max-w-[160px]" title={em.message_id}>
                          {em.message_id || 'N/A'}
                        </span>
                        {em.message_id && copyToClipboard && (
                          <button
                            type="button"
                            onClick={() => copyToClipboard(em.message_id, `msg-${em.id}`)}
                            className="text-[10px] px-2 py-0.5 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-300 rounded border border-slate-700 transition cursor-pointer"
                            title="Copy SMTP Message ID"
                          >
                            {copiedKey === `msg-${em.id}` ? '✓ Copied' : 'Copy'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default DispatchedEmailsTab;
