import React from 'react';
import { getMethodBadge } from './common/Badges.jsx';
import OverviewTab from './tabs/OverviewTab.jsx';
import CorrelationLogsTab from './tabs/CorrelationLogsTab.jsx';
import GitHubCodeTab from './tabs/GitHubCodeTab.jsx';
import AiCodeReviewTab from './tabs/AiCodeReviewTab.jsx';
import PullRequestsTab from './tabs/PullRequestsTab.jsx';
import DispatchedEmailsTab from './tabs/DispatchedEmailsTab.jsx';

export function IncidentDetailsPage({
  incident,
  onBack,
  handleStatusToggle,
  modalTab,
  setModalTab,
  parsedLocation,
  copyToClipboard,
  copiedKey,
  correlationLogs,
  loadingLogs,
  codeData,
  loadingCode,
  aiReview,
  aiReviewDetails,
  loadingReview,
  reviewError,
  reviewCached,
  selectedModel,
  onModelChange,
  onRegenerateReview,
  onOpenPrEditor,
  incidentPrs,
  loadingPrs,
  syncingPrs,
  prSyncMsg,
  onSyncPrs,
  onDismissSyncMsg,
  incidentEmails = [],
  loadingEmails = false,
  sendingEmail = false,
  emailAlertMsg = null,
  onSendEmailAlert,
  onRefreshEmails
}) {
  return (
    <div className="w-full min-h-screen flex flex-col animate-fadeIn">
      {/* Full-Page Sticky Top Header */}
      <header className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-6 py-3.5 shadow-xl">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 text-xs font-semibold transition shadow-sm group cursor-pointer"
              title="Return to Incidents Table (Esc)"
            >
              <span className="text-base text-rose-400 group-hover:-translate-x-1 transition font-bold">←</span>
              <span>Back to Incidents Table</span>
            </button>

            <div className="h-6 w-[1px] bg-slate-800 hidden sm:block" />

            <div className="flex items-center gap-2.5">
              <span className="font-mono text-base font-bold text-rose-400">
                INC-{incident.id}
              </span>
              {getMethodBadge(incident.http_method)}
              <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border inline-flex items-center gap-1 ${
                incident.status === 'OPEN'
                  ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                  : incident.status === 'PR_RAISED'
                  ? 'bg-purple-500/15 text-purple-300 border-purple-500/40'
                  : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
              }`}>
                {incident.status === 'PR_RAISED' ? '🚀 PR_RAISED' : incident.status}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => handleStatusToggle(incident.id, incident.status)}
              className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xs text-slate-300 border border-slate-700 font-medium transition cursor-pointer"
            >
              {incident.status === 'RESOLVED' ? 'Mark as OPEN' : 'Mark as RESOLVED'}
            </button>
            <button
              onClick={onBack}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-medium transition cursor-pointer"
              title="Return to Incidents Table"
            >
              <span>✕ Close</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-5">
        {/* Tabs Bar */}
        <div className="flex flex-wrap items-center gap-2 p-1.5 bg-slate-900 border border-slate-800 rounded-xl shadow-lg">
          <button
            type="button"
            onClick={() => setModalTab('details')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              modalTab === 'details'
                ? 'bg-rose-600 text-white shadow-md'
                : 'bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            Incident Overview & Details
          </button>
          <button
            type="button"
            onClick={() => setModalTab('correlation_logs')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-2 cursor-pointer ${
              modalTab === 'correlation_logs'
                ? 'bg-sky-600 text-white shadow-md'
                : 'bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <span>All Logs for Correlation ID</span>
            <span className="px-1.5 py-0.2 rounded bg-black/40 text-[10px] font-mono">
              {loadingLogs ? '...' : correlationLogs.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setModalTab('github_code')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
              modalTab === 'github_code'
                ? 'bg-purple-600 text-white shadow-md'
                : 'bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <span>💻 GitHub Source Code</span>
            {loadingCode && <span className="w-1.5 h-1.5 rounded-full bg-purple-300 animate-ping"></span>}
            {codeData?.success && (
              <span className="px-1.5 py-0.2 rounded bg-black/40 text-[10px] font-mono text-purple-200">
                :{codeData.targetLine}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setModalTab('code_review');
              if (!aiReview && !loadingReview) {
                onRegenerateReview(false);
              }
            }}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
              modalTab === 'code_review'
                ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-white shadow-md'
                : 'bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <span>🤖 AI Code Review</span>
            {loadingReview && <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping"></span>}
            {aiReview && !loadingReview && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setModalTab('pull_requests')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
              modalTab === 'pull_requests'
                ? 'bg-emerald-600 text-white shadow-md'
                : 'bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <span>🚀 Pull Requests</span>
            <span className="px-1.5 py-0.2 rounded bg-black/40 text-[10px] font-mono">
              {loadingPrs ? '...' : incidentPrs.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setModalTab('emails')}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
              modalTab === 'emails'
                ? 'bg-blue-600 text-white shadow-md'
                : 'bg-slate-800/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <span>📧 Dispatched Emails</span>
            <span className="px-1.5 py-0.2 rounded bg-black/40 text-[10px] font-mono">
              {loadingEmails ? '...' : incidentEmails.length}
            </span>
          </button>
        </div>

        {/* Tab Content Box */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4 text-xs">
          {modalTab === 'details' && (
            <OverviewTab
              incident={incident}
              parsedLocation={parsedLocation}
              copyToClipboard={copyToClipboard}
              copiedKey={copiedKey}
              emails={incidentEmails}
              loadingEmails={loadingEmails}
              sendingEmail={sendingEmail}
              emailAlertMsg={emailAlertMsg}
              onSendEmailAlert={onSendEmailAlert}
              onRefreshEmails={onRefreshEmails}
              onNavigateToEmails={() => setModalTab('emails')}
            />
          )}

          {modalTab === 'correlation_logs' && (
            <CorrelationLogsTab
              correlationLogs={correlationLogs}
              loadingLogs={loadingLogs}
              correlationId={incident.correlation_id}
            />
          )}

          {modalTab === 'github_code' && (
            <GitHubCodeTab
              codeData={codeData}
              loadingCode={loadingCode}
              incident={incident}
            />
          )}

          {modalTab === 'code_review' && (
            <AiCodeReviewTab
              aiReview={aiReview}
              aiReviewDetails={aiReviewDetails}
              loadingReview={loadingReview}
              reviewError={reviewError}
              reviewCached={reviewCached}
              selectedModel={selectedModel}
              onModelChange={onModelChange}
              onRegenerate={() => onRegenerateReview(true)}
              onOpenPrEditor={onOpenPrEditor}
            />
          )}

          {modalTab === 'pull_requests' && (
            <PullRequestsTab
              incident={incident}
              incidentPrs={incidentPrs}
              loadingPrs={loadingPrs}
              syncingPrs={syncingPrs}
              prSyncMsg={prSyncMsg}
              onSyncPrs={onSyncPrs}
              onOpenPrEditor={onOpenPrEditor}
              onDismissSyncMsg={onDismissSyncMsg}
            />
          )}

          {modalTab === 'emails' && (
            <DispatchedEmailsTab
              incident={incident}
              emails={incidentEmails}
              loadingEmails={loadingEmails}
              sendingEmail={sendingEmail}
              emailAlertMsg={emailAlertMsg}
              onSendEmailAlert={onSendEmailAlert}
              onRefreshEmails={onRefreshEmails}
              copyToClipboard={copyToClipboard}
              copiedKey={copiedKey}
            />
          )}
        </div>

        {/* Bottom Navigation & DB Footer */}
        <div className="flex items-center justify-between p-4 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-400 shadow-lg">
          <button
            onClick={onBack}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 font-semibold transition cursor-pointer"
          >
            <span className="text-rose-400 font-bold">←</span>
            <span>Back to Incidents Table</span>
          </button>
          <div className="flex items-center gap-4 text-slate-400">
            <span>Database: <strong className="text-slate-300">incident_tracker.incidents</strong></span>
          </div>
        </div>
      </main>
    </div>
  );
}

export default IncidentDetailsPage;
