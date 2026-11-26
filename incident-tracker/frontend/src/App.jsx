import React, { useState, useEffect } from 'react';
import IncidentsTable from './components/IncidentsTable.jsx';
import IncidentDetailsPage from './components/IncidentDetailsPage.jsx';
import AutoFixPage from './components/AutoFixPage.jsx';
import OnboardApplicationPage from './components/OnboardApplicationPage.jsx';
import PrEditorModal from './components/modals/PrEditorModal.jsx';

export function App() {
  const [incidents, setIncidents] = useState([]);
  const [applications, setApplications] = useState([]);
  const [appFilter, setAppFilter] = useState('ALL');
  const [showOnboardPage, setShowOnboardPage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [activeIncident, setActiveIncident] = useState(null);
  const [autofixIncidentId, setAutofixIncidentId] = useState(null);
  const [modalTab, setModalTab] = useState('details'); // 'details' | 'correlation_logs' | 'github_code' | 'code_review' | 'pull_requests'
  const [correlationLogs, setCorrelationLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [codeData, setCodeData] = useState(null);
  const [loadingCode, setLoadingCode] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(50);
  const [total, setTotal] = useState(0);
  const [copiedKey, setCopiedKey] = useState(null);

  // AI Review State
  const [aiReview, setAiReview] = useState(null);
  const [aiReviewDetails, setAiReviewDetails] = useState(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState(null);
  const [reviewCached, setReviewCached] = useState(false);
  const [selectedModel, setSelectedModel] = useState('gemini-2.5-flash');

  // PR Creation Modal State
  const [showPrModal, setShowPrModal] = useState(false);
  const [prCode, setPrCode] = useState('');
  const [prTitle, setPrTitle] = useState('');
  const [prDescription, setPrDescription] = useState('');
  const [prBranch, setPrBranch] = useState('');
  const [prDiffView, setPrDiffView] = useState('editor');
  const [raisingPr, setRaisingPr] = useState(false);
  const [prResult, setPrResult] = useState(null);
  const [prError, setPrError] = useState(null);

  // Pull Requests Tracking State
  const [incidentPrs, setIncidentPrs] = useState([]);
  const [loadingPrs, setLoadingPrs] = useState(false);
  const [syncingPrs, setSyncingPrs] = useState(false);
  const [prSyncMsg, setPrSyncMsg] = useState(null);

  // Dispatched Emails Tracking State
  const [incidentEmails, setIncidentEmails] = useState([]);
  const [loadingEmails, setLoadingEmails] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailAlertMsg, setEmailAlertMsg] = useState(null);

  // 0. Fetch Onboarded Applications
  const fetchApplications = async () => {
    try {
      const res = await fetch('/api/applications');
      const data = await res.json();
      if (data.success) {
        setApplications(data.applications || []);
      }
    } catch (err) {
      console.error('Error fetching applications:', err);
    }
  };

  useEffect(() => {
    fetchApplications();
  }, []);

  // 1. Fetch Incidents
  const fetchIncidents = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        status: filter,
        app_name: appFilter,
        limit,
        offset: (page - 1) * limit,
        search
      });
      const res = await fetch(`/api/incidents?${params}`);
      const data = await res.json();
      if (data.success) {
        setIncidents(data.incidents || []);
        setTotal(data.total || 0);
      }
    } catch (err) {
      console.error('Error fetching incidents:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncidents();
  }, [filter, appFilter, page, limit, search]);

  // Periodic polling every 30 seconds for new incidents
  useEffect(() => {
    const interval = setInterval(fetchIncidents, 30000);
    return () => clearInterval(interval);
  }, [filter, appFilter, page, limit, search]);

  // When activeIncident changes, reset tab to 'details' and fetch correlation logs
  useEffect(() => {
    if (!activeIncident || !activeIncident.correlation_id || activeIncident.correlation_id === 'N/A') {
      setCorrelationLogs([]);
      return;
    }
    setLoadingLogs(true);
    fetch(`/api/logs/correlation/${encodeURIComponent(activeIncident.correlation_id)}`)
      .then(res => res.json())
      .then(data => {
        if (data.success) setCorrelationLogs(data.logs || []);
      })
      .catch(err => console.error('Error fetching correlation logs:', err))
      .finally(() => setLoadingLogs(false));
  }, [activeIncident]);

  // When activeIncident changes, fetch GitHub code preview
  useEffect(() => {
    if (!activeIncident) {
      setCodeData(null);
      return;
    }
    setLoadingCode(true);
    fetch(`/api/incidents/${activeIncident.id}/code`)
      .then(res => res.json())
      .then(data => {
        setCodeData(data);
      })
      .catch(err => console.error('Error fetching code:', err))
      .finally(() => setLoadingCode(false));
  }, [activeIncident]);

  // Synchronize AI review and PRs when active incident changes
  useEffect(() => {
    setAiReview(null);
    setAiReviewDetails(null);
    setReviewError(null);
    setReviewCached(false);
    setPrResult(null);
    setPrError(null);
    if (activeIncident) {
      if (activeIncident.ai_review_details) {
        setAiReviewDetails(activeIncident.ai_review_details);
        setAiReview(activeIncident.ai_review_details.review_markdown);
        setReviewCached(true);
        setSelectedModel(activeIncident.ai_review_details.model_used || 'gemini-2.5-flash');
      } else {
        // Fetch full incident details + incident_ai_reviews row
        fetch(`/api/incidents/${activeIncident.id}`)
          .then(res => res.json())
          .then(data => {
            if (data.success && data.incident?.ai_review_details) {
              setAiReviewDetails(data.incident.ai_review_details);
              setAiReview(data.incident.ai_review_details.review_markdown);
              setReviewCached(true);
              setSelectedModel(data.incident.ai_review_details.model_used || 'gemini-2.5-flash');
            }
          })
          .catch(() => {});
      }
      fetchIncidentPrs(activeIncident.id, false);
      fetchIncidentEmails(activeIncident.id);
    } else {
      setIncidentPrs([]);
      setIncidentEmails([]);
    }
  }, [activeIncident]);

  // Press Escape to return to Incidents Table
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && activeIncident) {
        handleCloseIncident();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIncident]);

  // Handle direct navigation to /onboard, /details/:id, /autofix/:id and browser popstate (back/forward)
  useEffect(() => {
    const handleUrlRoute = async () => {
      if (window.location.pathname.match(/^\/(onboard|applications)/i)) {
        setShowOnboardPage(true);
        setAutofixIncidentId(null);
        setActiveIncident(null);
        return;
      }
      setShowOnboardPage(false);

      const autofixMatch = window.location.pathname.match(/^\/autofix\/(\d+)/i);
      if (autofixMatch) {
        setAutofixIncidentId(autofixMatch[1]);
        setActiveIncident(null);
        return;
      }
      setAutofixIncidentId(null);

      const match = window.location.pathname.match(/^\/details\/(\d+)/i);
      if (match) {
        const incidentId = match[1];
        try {
          const res = await fetch(`/api/incidents/${incidentId}`);
          const data = await res.json();
          if (data.success && data.incident) {
            setActiveIncident(data.incident);
            setModalTab('details');
          }
        } catch (err) {
          console.error('Error loading incident from URL /details/:id:', err);
        }
      } else if (!match && activeIncident) {
        setActiveIncident(null);
      }
    };

    handleUrlRoute();

    window.addEventListener('popstate', handleUrlRoute);
    return () => window.removeEventListener('popstate', handleUrlRoute);
  }, []);

  const handleOpenIncident = (inc) => {
    setAutofixIncidentId(null);
    setActiveIncident(inc);
    setModalTab('details');
    if (window.location.pathname !== `/details/${inc.id}`) {
      window.history.pushState(null, '', `/details/${inc.id}`);
    }
  };

  const handleCloseIncident = () => {
    setActiveIncident(null);
    setAutofixIncidentId(null);
    if (window.location.pathname.startsWith('/details/') || window.location.pathname.startsWith('/autofix/')) {
      window.history.pushState(null, '', '/');
    }
  };

  // Fetch AI Review
  const fetchAiReview = async (force = false, model = selectedModel) => {
    if (!activeIncident) return;
    setLoadingReview(true);
    setReviewError(null);
    try {
      const res = await fetch(`/api/incidents/${activeIncident.id}/ai-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ force, model })
      });
      const data = await res.json();
      if (data.success) {
        setAiReview(data.aiReview || data.review);
        if (data.aiReviewDetails) setAiReviewDetails(data.aiReviewDetails);
        setReviewCached(data.cached || false);
        if (data.modelUsed || data.model) setSelectedModel(data.modelUsed || data.model);
      } else {
        setReviewError(data.error || 'Failed to generate review');
      }
    } catch (err) {
      setReviewError(err.message || 'Error connecting to Gemini API');
    } finally {
      setLoadingReview(false);
    }
  };

  // Fetch PRs for an Incident
  const fetchIncidentPrs = async (incidentId, sync = false) => {
    if (!incidentId) return;
    if (sync) setSyncingPrs(true);
    else setLoadingPrs(true);

    try {
      const res = await fetch(`/api/incidents/${incidentId}/prs${sync ? '?sync=true' : ''}`);
      const data = await res.json();
      if (data.success) {
        setIncidentPrs(data.prs || []);
        if (sync) {
          setPrSyncMsg(`Successfully refreshed ${data.prs.length} PR(s) from GitHub API (${data.updatedCount || 0} status updates applied).`);
          setTimeout(() => setPrSyncMsg(null), 5000);
        }
      }
    } catch (err) {
      console.error('Error fetching incident PRs:', err);
    } finally {
      setLoadingPrs(false);
      setSyncingPrs(false);
    }
  };

  // Fetch Emails for an Incident
  const fetchIncidentEmails = async (incidentId) => {
    if (!incidentId) return;
    setLoadingEmails(true);
    try {
      const res = await fetch(`/api/incidents/${incidentId}/emails`);
      const data = await res.json();
      if (data.success) {
        setIncidentEmails(data.emails || []);
      }
    } catch (err) {
      console.error('Error fetching incident emails:', err);
    } finally {
      setLoadingEmails(false);
    }
  };

  // Dispatch or Resend Email Alert for an Incident
  const handleSendEmailAlert = async (incidentId) => {
    if (!incidentId) return;
    setSendingEmail(true);
    setEmailAlertMsg(null);
    try {
      const res = await fetch(`/api/incidents/${incidentId}/send-email`, {
        method: 'POST'
      });
      const data = await res.json();
      if (data.success) {
        setIncidentEmails(data.emails || []);
        setEmailAlertMsg(`Email alert dispatched successfully to ${data.result?.recipients?.join(', ') || 'recipients'}`);
        setTimeout(() => setEmailAlertMsg(null), 6000);
      } else {
        setEmailAlertMsg(`Failed to dispatch email: ${data.error || 'Server error'}`);
      }
    } catch (err) {
      setEmailAlertMsg(`Error: ${err.message}`);
    } finally {
      setSendingEmail(false);
    }
  };

  // Open PR Editor Modal with full AI fix & PR description preloaded from incident_ai_reviews
  const handleOpenPrEditor = () => {
    if (!activeIncident) return;
    const defaultBranch = `fix/inc-${activeIncident.id}-${activeIncident.http_method?.toLowerCase() || 'fix'}-${Date.now().toString().slice(-4)}`;
    const defaultTitle =
      aiReviewDetails?.pr_title ||
      `fix(inc-${activeIncident.id}): resolve ${activeIncident.http_method || ''} error in ${codeData?.fileName || 'code'}`;
    const defaultDesc =
      aiReviewDetails?.pr_description ||
      `## Automated Fix for Incident INC-${activeIncident.id}

### Incident Summary
- **Incident ID:** INC-${activeIncident.id}
- **Service:** \`${activeIncident.service_name}\`
- **Method:** \`${activeIncident.http_method}\`
- **Error:** ${activeIncident.error_message || activeIncident.message}
- **File:** \`${codeData?.repoPath || aiReviewDetails?.fix_file_path || ''}\` (Line #${codeData?.targetLine || 1})

### AI Review & Code Analysis
${aiReviewDetails?.review_markdown || aiReview || 'No formal AI review generated.'}

---
*Created via Incident Tracker AI Agent*`;

    setPrBranch(defaultBranch);
    setPrTitle(defaultTitle);
    setPrDescription(defaultDesc);
    setPrResult(null);
    setPrError(null);

    // Preload full patched file from incident_ai_reviews if available
    let baseCode = aiReviewDetails?.fix_new_code || codeData?.fullContent || '';
    if (!aiReviewDetails?.fix_new_code && aiReviewDetails?.fix_target_code && aiReviewDetails?.fix_replacement_code && baseCode.includes(aiReviewDetails.fix_target_code)) {
      baseCode = baseCode.replace(aiReviewDetails.fix_target_code, aiReviewDetails.fix_replacement_code);
    } else if (!aiReviewDetails?.fix_new_code && aiReview && codeData?.fullContent) {
      const codeMatch = aiReview.match(/```(?:javascript|js)?\n([\s\S]*?)```/);
      if (codeMatch && codeMatch[1]) {
        const cleanFix = codeMatch[1].trim();
        const lines = baseCode.split('\n');
        const targetLine = codeData.targetLine || 1;
        const targetIdx = Math.max(0, Math.min(targetLine - 1, lines.length - 1));
        lines.splice(targetIdx, 1, cleanFix);
        baseCode = lines.join('\n');
      }
    }

    setPrCode(baseCode);
    setShowPrModal(true);
  };

  // Submit PR to GitHub
  const handleCreatePr = async () => {
    if (!activeIncident || !codeData) return;
    setRaisingPr(true);
    setPrError(null);
    setPrResult(null);

    try {
      const res = await fetch(`/api/incidents/${activeIncident.id}/create-pr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filePath: aiReviewDetails?.fix_file_path || codeData.repoPath,
          fileContent: prCode,
          branchName: prBranch,
          prTitle: prTitle,
          prDescription: prDescription
        })
      });

      const data = await res.json();
      if (data.success) {
        setPrResult(data);
        await fetchIncidentPrs(activeIncident.id, false);
      } else {
        setPrError(data.error || 'Failed to create Pull Request');
      }
    } catch (err) {
      setPrError(err.message || 'Error communicating with GitHub API');
    } finally {
      setRaisingPr(false);
    }
  };

  const calculateLineChanges = () => {
    if (!codeData?.fullContent || !prCode) return 0;
    const original = codeData.fullContent.split('\n');
    const modified = prCode.split('\n');
    return Math.abs(modified.length - original.length);
  };

  const handleScanNow = async () => {
    setScanning(true);
    try {
      await fetch('/api/scan?range=now-1m', { method: 'POST' });
      await fetchIncidents();
    } catch (err) {
      console.error('Scan error:', err);
    } finally {
      setScanning(false);
    }
  };

  const handleClearAll = async () => {
    if (!window.confirm('Delete all records from incident_tracker DB?')) return;
    try {
      await fetch('/api/incidents', { method: 'DELETE' });
      setIncidents([]);
      setActiveIncident(null);
    } catch (err) {
      console.error('Delete error:', err);
    }
  };

  const handleStatusToggle = async (id, currentStatus) => {
    const nextStatus = currentStatus === 'RESOLVED' ? 'OPEN' : 'RESOLVED';
    try {
      await fetch(`/api/incidents/${id}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      setIncidents(prev => prev.map(inc => inc.id === id ? { ...inc, status: nextStatus } : inc));
      if (activeIncident && activeIncident.id === id) {
        setActiveIncident(prev => ({ ...prev, status: nextStatus }));
      }
    } catch (err) {
      console.error('Status update error:', err);
    }
  };

  const copyToClipboard = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  // Helper: Extract source location from stack trace for overview tab
  const getParsedLocation = (incident) => {
    if (!incident) return null;
    const st = incident.stack_trace || '';
    const match = st.match(/at (?:async )?(?:[a-zA-Z0-9_\$<>.]+\s+\()?([^()]+?):(\d+):(\d+)\)?/);
    if (match) {
      let rawPath = match[1].replace(/\\/g, '/');
      const funcMatch = st.match(/at (?:async )?([a-zA-Z0-9_\$<>.]+)\s+\(/);
      let repoPath = rawPath;
      const appFolder = `${incident.service_name || incident.app_name || 'network-operations'}/backend/`;
      if (repoPath.startsWith('file:///app/')) {
        repoPath = appFolder + repoPath.replace(/^file:\/\/\/app\//, '');
      } else if (repoPath.startsWith('/app/')) {
        repoPath = appFolder + repoPath.replace(/^\/app\//, '');
      } else if (repoPath.startsWith('network-operations/')) {
        repoPath = 'network-operations/backend/' + repoPath.replace(/^network-operations\//, '');
      } else if (repoPath.startsWith('payment-network/')) {
        repoPath = 'payment-network/backend/' + repoPath.replace(/^payment-network\//, '');
      } else if (repoPath.startsWith('user-management-api/')) {
        repoPath = appFolder + repoPath.replace(/^user-management-api\//, '');
      }
      return {
        repoPath,
        lineNumber: match[2],
        functionName: funcMatch ? funcMatch[1] : null
      };
    }
    return null;
  };

  if (autofixIncidentId) {
    return (
      <AutoFixPage
        incidentId={autofixIncidentId}
        onNavigateToDetails={(id) => {
          window.history.pushState(null, '', `/details/${id}`);
          window.dispatchEvent(new PopStateEvent('popstate'));
        }}
        onBackToHome={() => {
          window.history.pushState(null, '', '/');
          window.dispatchEvent(new PopStateEvent('popstate'));
        }}
      />
    );
  }

  if (showOnboardPage) {
    return (
      <div className="w-full min-h-screen bg-slate-950 text-slate-100 font-sans">
        <OnboardApplicationPage
          applications={applications}
          onRefreshApps={fetchApplications}
          onBackToIncidents={() => {
            setShowOnboardPage(false);
            window.history.pushState(null, '', '/');
            fetchIncidents();
          }}
          onFilterIncidentsByApp={(appName) => {
            setAppFilter(appName);
            setPage(1);
            setShowOnboardPage(false);
            window.history.pushState(null, '', '/');
          }}
        />
      </div>
    );
  }

  return (
    <div className="w-full min-h-screen bg-slate-950 text-slate-100 font-sans">
      {!activeIncident ? (
        <IncidentsTable
          incidents={incidents}
          applications={applications}
          appFilter={appFilter}
          setAppFilter={(val) => {
            setAppFilter(val);
            setPage(1);
          }}
          onNavigateToOnboard={() => {
            setShowOnboardPage(true);
            window.history.pushState(null, '', '/onboard');
          }}
          loading={loading}
          scanning={scanning}
          filter={filter}
          setFilter={setFilter}
          search={search}
          setSearch={setSearch}
          page={page}
          setPage={setPage}
          limit={limit}
          setLimit={setLimit}
          total={total}
          handleScanNow={handleScanNow}
          handleClearAll={handleClearAll}
          handleStatusToggle={handleStatusToggle}
          onSelectIncident={handleOpenIncident}
        />
      ) : (
        <IncidentDetailsPage
          incident={activeIncident}
          onBack={handleCloseIncident}
          handleStatusToggle={handleStatusToggle}
          modalTab={modalTab}
          setModalTab={setModalTab}
          parsedLocation={getParsedLocation(activeIncident)}
          copyToClipboard={copyToClipboard}
          copiedKey={copiedKey}
          correlationLogs={correlationLogs}
          loadingLogs={loadingLogs}
          codeData={codeData}
          loadingCode={loadingCode}
          aiReview={aiReview}
          aiReviewDetails={aiReviewDetails}
          loadingReview={loadingReview}
          reviewError={reviewError}
          reviewCached={reviewCached}
          selectedModel={selectedModel}
          onModelChange={(newModel) => {
            setSelectedModel(newModel);
            fetchAiReview(true, newModel);
          }}
          onRegenerateReview={(force) => fetchAiReview(force)}
          onOpenPrEditor={handleOpenPrEditor}
          incidentPrs={incidentPrs}
          loadingPrs={loadingPrs}
          syncingPrs={syncingPrs}
          prSyncMsg={prSyncMsg}
          onSyncPrs={() => fetchIncidentPrs(activeIncident.id, true)}
          onDismissSyncMsg={() => setPrSyncMsg(null)}
          incidentEmails={incidentEmails}
          loadingEmails={loadingEmails}
          sendingEmail={sendingEmail}
          emailAlertMsg={emailAlertMsg}
          onSendEmailAlert={handleSendEmailAlert}
          onRefreshEmails={() => fetchIncidentEmails(activeIncident.id)}
        />
      )}

      {/* PR Editor Modal */}
      <PrEditorModal
        isOpen={showPrModal}
        onClose={() => setShowPrModal(false)}
        incident={activeIncident}
        codeData={codeData}
        prCode={prCode}
        setPrCode={setPrCode}
        prTitle={prTitle}
        setPrTitle={setPrTitle}
        prBranch={prBranch}
        setPrBranch={setPrBranch}
        prDiffView={prDiffView}
        setPrDiffView={setPrDiffView}
        raisingPr={raisingPr}
        prError={prError}
        prResult={prResult}
        handleCreatePr={handleCreatePr}
        calculateLineChanges={calculateLineChanges}
      />
    </div>
  );
}

export default App;
