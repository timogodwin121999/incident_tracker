import React, { useState, useEffect } from 'react';

export default function App() {
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [activeIncident, setActiveIncident] = useState(null); // Dialog box state
  const [modalTab, setModalTab] = useState('details'); // 'details' | 'correlation_logs' | 'github_code' | 'code_review'
  const [correlationLogs, setCorrelationLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [codeData, setCodeData] = useState(null);
  const [loadingCode, setLoadingCode] = useState(false);
  const [showFullCode, setShowFullCode] = useState(false);
  const [aiReview, setAiReview] = useState(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState(null);
  const [reviewCached, setReviewCached] = useState(false);
  const [showPrEditor, setShowPrEditor] = useState(false);
  const [prFilePath, setPrFilePath] = useState('');
  const [prBranchName, setPrBranchName] = useState('');
  const [prTitle, setPrTitle] = useState('');
  const [prCodeContent, setPrCodeContent] = useState('');
  const [creatingPr, setCreatingPr] = useState(false);
  const [prResult, setPrResult] = useState(null);
  const [prError, setPrError] = useState(null);
  const [expandedLogId, setExpandedLogId] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [selectedModel, setSelectedModel] = useState('gemini-2.5-flash-lite');
  const [filter, setFilter] = useState('ALL');
  const [incidentPrs, setIncidentPrs] = useState([]);
  const [loadingPrs, setLoadingPrs] = useState(false);
  const [syncingPrs, setSyncingPrs] = useState(false);
  const [prSyncMsg, setPrSyncMsg] = useState(null);

  const fetchIncidentPrs = async (incidentId, sync = false) => {
    if (!incidentId) return;
    if (sync) {
      setSyncingPrs(true);
      setPrSyncMsg(null);
    } else {
      setLoadingPrs(true);
    }
    try {
      const url = sync ? `/api/incidents/${incidentId}/prs?sync=true` : `/api/incidents/${incidentId}/prs`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setIncidentPrs(data.pullRequests || []);
        if (sync) {
          const count = data.pullRequests?.length || 0;
          setPrSyncMsg(`✓ Live status updated from GitHub into database for ${count} Pull Request(s).`);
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

  const fetchIncidents = async () => {
    try {
      const res = await fetch('/api/incidents');
      const data = await res.json();
      if (data.success) {
        setIncidents(data.incidents);
      }
    } catch (err) {
      console.error('Failed to fetch incidents:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncidents();
    const interval = setInterval(fetchIncidents, 10000); // 10s auto-refresh
    return () => clearInterval(interval);
  }, []);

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
        if (data.success) {
          setCorrelationLogs(data.logs || []);
        }
      })
      .catch(err => console.error('Error fetching correlation logs:', err))
      .finally(() => setLoadingLogs(false));
  }, [activeIncident]);

  // When activeIncident changes, also fetch GitHub code preview
  useEffect(() => {
    if (!activeIncident) {
      setCodeData(null);
      setShowFullCode(false);
      return;
    }
    setLoadingCode(true);
    fetch(`/api/incidents/${activeIncident.id}/code`)
      .then(res => res.json())
      .then(data => {
        setCodeData(data);
      })
      .catch(err => {
        console.error('Error fetching GitHub code preview:', err);
        setCodeData({ success: false, error: err.message });
      })
      .finally(() => setLoadingCode(false));
  }, [activeIncident]);

  // Synchronize AI review and PRs when active incident changes (use cached DB review if available)
  useEffect(() => {
    setShowPrEditor(false);
    setPrResult(null);
    setPrError(null);
    if (activeIncident) {
      setAiReview(activeIncident.ai_review || null);
      setReviewCached(!!activeIncident.ai_review);
      setReviewError(null);
      fetchIncidentPrs(activeIncident.id);
    } else {
      setAiReview(null);
      setReviewError(null);
      setReviewCached(false);
      setIncidentPrs([]);
    }
  }, [activeIncident]);

  // Press Escape to return to Incidents Table
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && activeIncident) {
        setActiveIncident(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeIncident]);

  // Helper to extract the actual suggested code fix (prefers "After" block)
  const extractSuggestedCode = (text) => {
    if (!text) return '';
    // Match code block following "After", "Resilient", "Recommended", or "Fix"
    const afterRegex = /(?:###*|####*)\s*(?:After|Resilient|Recommended|Solution|Fix)[\s\S]*?```(?:[a-zA-Z0-9_\-\+]*)\n([\s\S]*?)```/i;
    const match = text.match(afterRegex);
    if (match && match[1]) {
      return match[1].trim();
    }
    // Otherwise find all code blocks and pick the last one (since "Before" usually comes first)
    const allBlocks = [...text.matchAll(/```(?:[a-zA-Z0-9_\-\+]*)\n([\s\S]*?)```/g)];
    if (allBlocks.length > 1) {
      return allBlocks[allBlocks.length - 1][1].trim();
    }
    if (allBlocks.length === 1) {
      return allBlocks[0][1].trim();
    }
    return '';
  };

  // Helper to apply the suggested fix into the full file content around the target line or function
  const applyFixToFile = (fullContent, suggestedCode, targetLine, incident) => {
    if (!fullContent) return suggestedCode || '';
    if (!suggestedCode) return fullContent;

    const banner = [
      `// =========================================================================`,
      `// [AI Incident Fix - INC-${incident?.id || 'AUTO'}]: Applied fix for ${incident?.http_method || 'HTTP'} error`,
      `// =========================================================================`
    ].join('\n');

    const lines = fullContent.split('\n');
    if (targetLine && targetLine > 0 && targetLine <= lines.length) {
      const insertIdx = Math.min(lines.length, targetLine);
      const before = lines.slice(0, insertIdx);
      const after = lines.slice(insertIdx);
      return [
        ...before,
        '',
        banner,
        suggestedCode,
        '// =========================================================================',
        '',
        ...after
      ].join('\n');
    }

    // Fallback: append at end
    return [
      fullContent.trimEnd(),
      '',
      banner,
      suggestedCode,
      '// =========================================================================',
      ''
    ].join('\n');
  };

  const handleOpenPrEditor = () => {
    const defaultPath = codeData?.repoPath || (activeIncident?.file_path || 'kibana-logging-demo/backend/src/routes/simulate.routes.js');
    setPrFilePath(defaultPath);
    const shortTs = Date.now().toString().slice(-4);
    setPrBranchName(`fix/inc-${activeIncident.id}-${activeIncident.http_method?.toLowerCase() || 'fix'}-${shortTs}`);
    setPrTitle(`fix(inc-${activeIncident.id}): resolve ${activeIncident.http_method || ''} error in ${defaultPath.split('/').pop()}`);
    
    // Extract actual suggested code fix (After block)
    const suggestedSnippet = extractSuggestedCode(aiReview);

    // Apply the fix into the file by default so there is a real diff/code change ready!
    let initialCode = '';
    if (codeData?.fullContent && suggestedSnippet) {
      initialCode = applyFixToFile(codeData.fullContent, suggestedSnippet, codeData.targetLine, activeIncident);
    } else if (suggestedSnippet) {
      initialCode = suggestedSnippet;
    } else {
      initialCode = codeData?.fullContent || '// Write or paste your suggested code fix here\n';
    }

    setPrCodeContent(initialCode);
    setPrResult(null);
    setPrError(null);
    setShowPrEditor(true);
  };

  const handleApplyAiFix = () => {
    const suggested = extractSuggestedCode(aiReview);
    if (!suggested) {
      alert('No suggested code block found in AI review.');
      return;
    }
    const merged = applyFixToFile(codeData?.fullContent || prCodeContent, suggested, codeData?.targetLine, activeIncident);
    setPrCodeContent(merged);
    setPrError(null);
  };

  const handleInsertAiSnippet = () => {
    const suggested = extractSuggestedCode(aiReview);
    if (suggested) {
      setPrCodeContent(suggested);
      setPrError(null);
    } else {
      alert('No suggested code snippet found in AI review.');
    }
  };

  const handleResetOriginalCode = () => {
    if (codeData?.fullContent) {
      setPrCodeContent(codeData.fullContent);
      setPrError(null);
    }
  };

  const isCodeChanged = Boolean(
    prCodeContent && 
    prCodeContent.trim() !== (codeData?.fullContent || '').trim() && 
    prCodeContent.trim().length > 0
  );

  const handleCreatePr = async () => {
    if (!prFilePath || !prCodeContent) {
      alert('File path and code content are required.');
      return;
    }
    if (!isCodeChanged) {
      setPrError('⚠️ Cannot raise PR: No code changes detected! The code in the editor is identical to the file in the repository (this would result in 0 files changed). Please click "Apply AI Fix to File" or edit the code before raising the PR.');
      return;
    }
    setCreatingPr(true);
    setPrError(null);
    try {
      const res = await fetch(`/api/incidents/${activeIncident.id}/create-pr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filePath: prFilePath,
          fileContent: prCodeContent,
          branchName: prBranchName,
          prTitle: prTitle,
          prDescription: aiReview || ''
        })
      });
      const data = await res.json();
      if (data.success) {
        setPrResult(data);
        fetchIncidentPrs(activeIncident.id);
        fetchIncidents();
      } else {
        setPrError(data.error || 'Failed to create Pull Request on GitHub');
      }
    } catch (err) {
      setPrError(err.message);
    } finally {
      setCreatingPr(false);
    }
  };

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
        setAiReview(data.review);
        setReviewCached(!!data.cached);
      } else {
        setReviewError(data.error || 'Failed to generate AI code review from Gemini.');
      }
    } catch (err) {
      setReviewError(err.message);
    } finally {
      setLoadingReview(false);
    }
  };

  const handleScanNow = async () => {
    setScanning(true);
    try {
      await fetch('/api/scan', { method: 'POST' });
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
    const nextStatus = currentStatus === 'OPEN' ? 'RESOLVED' : 'OPEN';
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

  const filteredIncidents = incidents.filter(inc => {
    if (filter === 'ALL') return true;
    return inc.status === filter;
  });

  const getLogLevelBadge = (level) => {
    switch (level?.toLowerCase()) {
      case 'error':
      case 'fatal':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30">ERROR</span>;
      case 'warn':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">WARN</span>;
      case 'info':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">INFO</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-500/20 text-slate-400 border border-slate-500/30">{level?.toUpperCase() || 'LOG'}</span>;
    }
  };

  const getMethodBadge = (method) => {
    const m = (method || 'UNKNOWN').toUpperCase();
    switch (m) {
      case 'GET':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-cyan-500/15 text-cyan-400 border border-cyan-500/30">GET</span>;
      case 'POST':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">POST</span>;
      case 'PUT':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-amber-500/15 text-amber-400 border border-amber-500/30">PUT</span>;
      case 'DELETE':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-rose-500/15 text-rose-400 border border-rose-500/30">DELETE</span>;
      case 'PATCH':
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-purple-500/15 text-purple-400 border border-purple-500/30">PATCH</span>;
      default:
        return <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-slate-800 text-slate-400 border border-slate-700">{m}</span>;
    }
  };

  return (
    <div className="w-full min-h-screen bg-slate-950 text-slate-100 font-sans">
      {!activeIncident ? (
        <div className="p-6">
      
      {/* Full-width Header */}
      <div className="w-full flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4 mb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-3">
            Incident Tracker
            <span className="text-xs font-mono font-normal px-2.5 py-0.5 rounded bg-rose-500/10 border border-rose-500/20 text-rose-400">
              DB: incident_tracker
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Cron job scans Kibana / Elasticsearch logs table every 1 minute strictly for past 1-minute errors.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="flex items-center gap-2 text-xs font-mono text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-3 py-1.5 rounded-lg">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            Cron Active (Every 1 Min)
          </span>

          <button
            onClick={handleScanNow}
            disabled={scanning}
            className="text-xs font-semibold px-4 py-1.5 bg-rose-600 hover:bg-rose-500 active:scale-95 text-white rounded-lg transition disabled:opacity-50"
          >
            {scanning ? 'Scanning...' : 'Scan Now'}
          </button>

          <button
            onClick={handleClearAll}
            className="text-xs font-semibold px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition border border-slate-700"
            title="Empty incident_tracker DB"
          >
            Clear DB
          </button>
        </div>
      </div>

      {/* Filter and stats bar */}
      <div className="w-full flex items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">Total: <strong className="text-slate-200">{incidents.length}</strong></span>
          <span className="text-slate-500">•</span>
          <span className="text-rose-400">Open: <strong>{incidents.filter(i => i.status === 'OPEN').length}</strong></span>
          <span className="text-slate-500">•</span>
          <span className="text-emerald-400">Resolved: <strong>{incidents.filter(i => i.status === 'RESOLVED').length}</strong></span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">Filter:</span>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-lg px-2.5 py-1 focus:outline-none"
          >
            <option value="ALL">All ({incidents.length})</option>
            <option value="OPEN">Open ({incidents.filter(i => i.status === 'OPEN').length})</option>
            <option value="RESOLVED">Resolved ({incidents.filter(i => i.status === 'RESOLVED').length})</option>
          </select>
        </div>
      </div>

      {/* Full-Screen Minimal Table */}
      <div className="w-full bg-slate-900/80 border border-slate-800 rounded-xl overflow-hidden shadow-2xl">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-950/70 text-slate-400 font-semibold uppercase text-[11px]">
              <th className="py-3.5 px-4 w-24">Incident #</th>
              <th className="py-3.5 px-3 w-20">Method</th>
              <th className="py-3.5 px-4 w-72">Correlation ID</th>
              <th className="py-3.5 px-6">Error / Message</th>
              <th className="py-3.5 px-4 w-44">Date & Time</th>
              <th className="py-3.5 px-4 w-28">Status</th>
              <th className="py-3.5 px-4 w-24 text-right">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {loading ? (
              <tr>
                <td colSpan="7" className="py-16 text-center text-slate-400">
                  Loading incidents...
                </td>
              </tr>
            ) : filteredIncidents.length === 0 ? (
              <tr>
                <td colSpan="7" className="py-16 text-center text-slate-400">
                  <div className="text-sm font-medium">No incidents in database</div>
                  <div className="text-xs text-slate-500 mt-1">Click "Scan Now" or wait for 1-minute cron scan from Kibana logs.</div>
                </td>
              </tr>
            ) : (
              filteredIncidents.map((inc) => (
                <tr 
                  key={inc.id}
                  onClick={() => {
                    setActiveIncident(inc);
                    setModalTab('details');
                  }}
                  className="hover:bg-slate-800/40 transition cursor-pointer"
                >
                  {/* Incident # */}
                  <td className="py-3.5 px-4 font-mono font-semibold text-rose-400 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span>INC-{inc.id}</span>
                      {inc.pr_count > 0 && (
                        <span 
                          className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-sans font-bold flex items-center gap-1 shadow-sm"
                          title={`${inc.pr_count} Pull Request(s) raised for this incident`}
                        >
                          <span>🚀</span>
                          <span>{inc.pr_count} PR{inc.pr_count > 1 ? 's' : ''}</span>
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Method */}
                  <td className="py-3.5 px-3 whitespace-nowrap">
                    {getMethodBadge(inc.http_method)}
                  </td>

                  {/* Correlation ID */}
                  <td className="py-3.5 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center gap-2 font-mono text-[11px] text-sky-400">
                      <span>{inc.correlation_id}</span>
                      <button
                        onClick={() => copyToClipboard(inc.correlation_id, `corr-${inc.id}`)}
                        className="text-slate-500 hover:text-slate-200 text-xs transition"
                        title="Copy Correlation ID"
                      >
                        {copiedKey === `corr-${inc.id}` ? '✓' : '⧉'}
                      </button>
                    </div>
                  </td>

                  {/* Error / Message */}
                  <td className="py-3.5 px-6">
                    <div className="font-medium text-slate-100 line-clamp-2">
                      {inc.message}
                    </div>
                  </td>

                  {/* Date & Time */}
                  <td className="py-3.5 px-4 whitespace-nowrap font-mono text-slate-400 text-[11px]">
                    <div>{new Date(inc.date_time).toLocaleDateString()}</div>
                    <div className="text-slate-500 text-[10px]">{new Date(inc.date_time).toLocaleTimeString()}</div>
                  </td>

                  {/* Status Toggle */}
                  <td className="py-3.5 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => handleStatusToggle(inc.id, inc.status)}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition ${
                        inc.status === 'OPEN'
                          ? 'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20'
                          : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                      }`}
                    >
                      {inc.status}
                    </button>
                  </td>

                  {/* Details Button */}
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveIncident(inc);
                        setModalTab('details');
                      }}
                      className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium border border-slate-700 transition"
                    >
                      Details
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

        </div>
      ) : (
        /* Dedicated Full-Page Incident Details View */
        <div className="w-full min-h-screen flex flex-col animate-fadeIn">
          {/* Full-Page Sticky Top Header */}
          <header className="sticky top-0 z-40 bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-6 py-3.5 shadow-xl">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveIncident(null)}
                  className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 text-xs font-semibold transition shadow-sm group cursor-pointer"
                  title="Return to Incidents Table (Esc)"
                >
                  <span className="text-base text-rose-400 group-hover:-translate-x-1 transition font-bold">←</span>
                  <span>Back to Incidents Table</span>
                </button>
                <div className="h-6 w-[1px] bg-slate-800 hidden sm:block" />
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-base font-bold text-rose-400">
                    INC-{activeIncident.id}
                  </span>
                  {getMethodBadge(activeIncident.http_method)}
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                    activeIncident.status === 'OPEN'
                      ? 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                      : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  }`}>
                    {activeIncident.status}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  onClick={() => handleStatusToggle(activeIncident.id, activeIncident.status)}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-xs text-slate-300 border border-slate-700 font-medium transition cursor-pointer"
                >
                  Mark as {activeIncident.status === 'OPEN' ? 'RESOLVED' : 'OPEN'}
                </button>
                <button
                  onClick={() => setActiveIncident(null)}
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
                    fetchAiReview(false);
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
            </div>

            {/* Details Content Box */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4 text-xs">
              
              {/* TAB 1: Incident Details */}
              {modalTab === 'details' && (
                <>
                  {/* Error Message banner */}
                  <div className="bg-rose-950/30 border border-rose-900/40 p-3.5 rounded-xl">
                    <div className="text-slate-400 font-semibold mb-1">Error Message:</div>
                    <div className="text-rose-200 font-mono text-xs whitespace-pre-wrap">
                      {activeIncident.error_message || activeIncident.message}
                    </div>
                  </div>

                  {/* Metadata Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Correlation ID */}
                    <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
                      <div className="text-slate-400 font-medium mb-1 flex items-center justify-between">
                        <span>Correlation ID (Request ID)</span>
                        <button
                          onClick={() => copyToClipboard(activeIncident.correlation_id, 'modal-corr')}
                          className="text-slate-400 hover:text-white"
                        >
                          {copiedKey === 'modal-corr' ? '✓ Copied' : '⧉ Copy'}
                        </button>
                      </div>
                      <div className="font-mono text-sky-400 text-xs break-all">
                        {activeIncident.correlation_id}
                      </div>
                    </div>

                    {/* Log ID */}
                    <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
                      <div className="text-slate-400 font-medium mb-1 flex items-center justify-between">
                        <span>Log ID (Kibana Document ID)</span>
                        <button
                          onClick={() => copyToClipboard(activeIncident.log_id, 'modal-logid')}
                          className="text-slate-400 hover:text-white"
                        >
                          {copiedKey === 'modal-logid' ? '✓ Copied' : '⧉ Copy'}
                        </button>
                      </div>
                      <div className="font-mono text-indigo-400 text-xs break-all">
                        {activeIncident.log_id}
                      </div>
                    </div>

                    {/* Service & HTTP Context */}
                    <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
                      <div className="text-slate-400 font-medium mb-1">Service & HTTP Method</div>
                      <div className="flex items-center gap-2 mt-1">
                        {getMethodBadge(activeIncident.http_method)}
                        <span className="text-slate-100 font-bold font-mono">{activeIncident.service_name}</span>
                      </div>
                      {activeIncident.url_path && (
                        <div className="text-slate-300 font-mono mt-1.5 flex items-center gap-1.5 flex-wrap">
                          <span className="text-slate-400">Endpoint:</span>
                          <span className="text-sky-300">{activeIncident.url_path}</span> 
                          {activeIncident.status_code && (
                            <span className="px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 text-[10px]">
                              Status {activeIncident.status_code}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Date & Time */}
                    <div className="bg-slate-950/60 p-3 rounded-xl border border-slate-800">
                      <div className="text-slate-400 font-medium mb-1">Date & Time</div>
                      <div className="text-slate-200 font-mono">
                        Log Time: {activeIncident.date_time}
                      </div>
                      <div className="text-slate-400 font-mono text-[11px] mt-1">
                        Recorded in DB: {activeIncident.created_at}
                      </div>
                    </div>
                  </div>

                  {/* Raised Pull Requests Section */}
                  {incidentPrs.length > 0 && (
                    <div className="bg-emerald-950/20 border border-emerald-800/40 p-4 rounded-xl space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-emerald-300 text-xs flex items-center gap-1.5">
                          <span>🚀 Raised Pull Requests ({incidentPrs.length}):</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setModalTab('pull_requests')}
                          className="text-[11px] text-emerald-400 hover:underline font-medium"
                        >
                          View Full PRs Tab →
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {incidentPrs.map((pr) => (
                          <a
                            key={pr.id}
                            href={pr.pr_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between p-3 rounded-xl bg-slate-900/90 border border-slate-800 hover:border-emerald-600 transition group"
                          >
                            <div className="space-y-0.5 truncate">
                              <div className="font-bold text-white text-xs flex items-center gap-1.5">
                                <span className="px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-400 font-mono text-[10px]">
                                  PR #{pr.pr_number}
                                </span>
                                <span className="text-slate-300 font-normal truncate">{pr.pr_title}</span>
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono">
                                branch: {pr.branch_name}
                              </div>
                            </div>
                            <span className="text-emerald-400 group-hover:translate-x-0.5 transition text-xs ml-2">↗</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Stack Trace (if present) */}
                  {activeIncident.stack_trace && (
                    <div>
                      <div className="flex items-center justify-between mb-1 font-mono">
                        <div className="text-slate-400 font-semibold">Stack Trace:</div>
                        {codeData?.githubUrl && (
                          <a
                            href={codeData.githubUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-purple-400 hover:text-purple-300 bg-purple-950/60 border border-purple-800/60 px-2 py-0.5 rounded transition"
                          >
                            <span>Open Line {codeData.targetLine} on GitHub</span>
                            <span>↗</span>
                          </a>
                        )}
                      </div>
                      <pre className="p-3 bg-slate-950 text-rose-300/90 font-mono text-[11px] rounded-xl border border-slate-800 overflow-x-auto max-h-40 leading-relaxed whitespace-pre-wrap">
                        {activeIncident.stack_trace}
                      </pre>
                    </div>
                  )}

                  {/* Raw Kibana Log Document */}
                  {activeIncident.raw_log && (
                    <div>
                      <div className="text-slate-400 font-semibold mb-1 font-mono">Raw Kibana Log Record (JSON):</div>
                      <pre className="p-3 bg-slate-950 text-slate-300 font-mono text-[11px] rounded-xl border border-slate-800 overflow-x-auto max-h-44 leading-relaxed whitespace-pre-wrap">
                        {(() => {
                          try {
                            return JSON.stringify(JSON.parse(activeIncident.raw_log), null, 2);
                          } catch {
                            return activeIncident.raw_log;
                          }
                        })()}
                      </pre>
                    </div>
                  )}
                </>
              )}

              {/* TAB 2: All Logs for Correlation ID */}
              {modalTab === 'correlation_logs' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-400 bg-slate-950/50 p-2.5 rounded-lg border border-slate-800">
                    <div>
                      Tracking full request lifecycle for Correlation ID:{' '}
                      <strong className="text-sky-400 font-mono">{activeIncident.correlation_id}</strong>
                    </div>
                    <span className="text-[11px] text-slate-500">
                      Sorted chronologically (ASC)
                    </span>
                  </div>

                  {loadingLogs ? (
                    <div className="py-12 text-center text-slate-400">
                      Querying Kibana / Elasticsearch for related logs...
                    </div>
                  ) : correlationLogs.length === 0 ? (
                    <div className="py-12 text-center text-slate-400">
                      No logs found in Kibana matching this Correlation ID.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {correlationLogs.map((log, idx) => (
                        <div
                          key={log.id || idx}
                          className={`p-3 rounded-xl border transition ${
                            log.level === 'error' || log.level === 'fatal'
                              ? 'bg-rose-950/20 border-rose-900/40'
                              : 'bg-slate-950/60 border-slate-800/80 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-slate-500 font-semibold">#{idx + 1}</span>
                              {getLogLevelBadge(log.level)}
                              {getMethodBadge(log.method || activeIncident.http_method)}
                              <span className="font-mono text-slate-400 px-2 py-0.5 rounded bg-slate-900 border border-slate-800">
                                {log.service}
                              </span>
                              {log.statusCode && (
                                <span className={`font-mono px-1.5 py-0.2 rounded text-[10px] ${
                                  log.statusCode >= 400 ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                                }`}>
                                  HTTP {log.statusCode}
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-slate-400">
                              {log.timestamp ? new Date(log.timestamp).toLocaleTimeString() + '.' + new Date(log.timestamp).getMilliseconds() : ''}
                            </span>
                          </div>

                          <div className="font-mono text-xs text-slate-200 whitespace-pre-wrap">
                            {log.message}
                          </div>

                          {log.error && (
                            <div className="mt-2 text-rose-300 font-mono text-[11px] bg-rose-950/40 p-2 rounded border border-rose-900/40">
                              {log.error.message || log.error.stack || JSON.stringify(log.error)}
                            </div>
                          )}

                          {/* Raw Log Toggle */}
                          <div className="mt-2 pt-2 border-t border-slate-800/50 flex justify-end">
                            <button
                              type="button"
                              onClick={() => setExpandedLogId(expandedLogId === log.id ? null : log.id)}
                              className="text-[10px] text-slate-400 hover:text-slate-200 font-mono"
                            >
                              {expandedLogId === log.id ? 'Hide Raw JSON ▲' : 'View Raw JSON ▼'}
                            </button>
                          </div>

                          {expandedLogId === log.id && (
                            <pre className="mt-2 p-2.5 bg-slate-950 text-slate-300 text-[10px] font-mono rounded border border-slate-800 overflow-x-auto max-h-36 whitespace-pre-wrap">
                              {JSON.stringify(log.raw, null, 2)}
                            </pre>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: GitHub Source Code Viewer */}
              {modalTab === 'github_code' && (
                <div className="space-y-4">
                  {loadingCode ? (
                    <div className="py-16 text-center text-slate-400">
                      <div className="text-xl mb-2 animate-bounce">⏳</div>
                      <div>Fetching code snippet from GitHub repository...</div>
                    </div>
                  ) : !codeData?.success ? (
                    <div className="bg-slate-900 border border-slate-800 p-6 rounded-xl text-center space-y-3">
                      <div className="text-rose-400 font-semibold text-sm">
                        {codeData?.error || 'Unable to retrieve source code from GitHub'}
                      </div>
                      <p className="text-slate-400 text-xs max-w-md mx-auto">
                        {codeData?.parsed 
                          ? `Extracted file: ${codeData.parsed.repoPath} (Line ${codeData.parsed.lineNumber}). It may not exist in the remote branch.`
                          : 'The stack trace did not reference a known application file or service.'}
                      </p>
                      {codeData?.githubUrl && (
                        <a
                          href={codeData.githubUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block mt-2 px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs border border-slate-700"
                        >
                          Open on GitHub ↗
                        </a>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {/* File Path & GitHub Info Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-950/80 border border-slate-800 rounded-xl">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-purple-400 font-mono text-xs font-semibold">
                            📁 {codeData.repoPath}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-mono border border-rose-500/30">
                            Line {codeData.targetLine}
                          </span>
                          {codeData.functionName && codeData.functionName !== 'anonymous' && (
                            <span className="text-slate-400 text-xs font-mono">
                              fn: <strong className="text-slate-200">{codeData.functionName}()</strong>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setShowFullCode(!showFullCode)}
                            className="px-2.5 py-1 text-[11px] rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                          >
                            {showFullCode ? 'Show Context (±15 lines)' : 'Show Full File'}
                          </button>
                          <a
                            href={codeData.githubUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-purple-600 hover:bg-purple-500 text-white text-xs font-medium shadow transition"
                          >
                            <span>Open on GitHub</span>
                            <span>↗</span>
                          </a>
                        </div>
                      </div>

                      {/* Code Snippet Viewer */}
                      <div className="bg-slate-950 rounded-xl border border-slate-800 overflow-hidden font-mono text-xs shadow-inner">
                        <div className="px-4 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-slate-400 text-[11px]">
                          <span>
                            Showing {showFullCode ? `all ${codeData.totalLines} lines` : `lines ${codeData.startLine} to ${codeData.endLine}`}
                          </span>
                          <span className="text-rose-400 font-medium">● Error thrown on line {codeData.targetLine}</span>
                        </div>

                        <div className="overflow-x-auto max-h-[440px] p-2">
                          <table className="w-full border-collapse">
                            <tbody>
                              {(showFullCode 
                                ? codeData.fullContent.split('\n').map((code, idx) => ({
                                    lineNumber: idx + 1,
                                    code,
                                    isErrorLine: (idx + 1) === codeData.targetLine
                                  }))
                                : codeData.lines
                              ).map((line) => (
                                <tr
                                  key={line.lineNumber}
                                  className={`transition ${
                                    line.isErrorLine
                                      ? 'bg-rose-950/80 border-l-4 border-rose-500 text-rose-200'
                                      : 'hover:bg-slate-900/60 text-slate-300'
                                  }`}
                                >
                                  <td className="py-0.5 px-3 select-none text-right font-mono text-[11px] text-slate-600 w-12 border-r border-slate-900">
                                    {line.lineNumber}
                                  </td>
                                  <td className="py-0.5 px-4 whitespace-pre font-mono text-[11px]">
                                    {line.isErrorLine && (
                                      <span className="inline-block mr-2 px-1.5 py-0.2 rounded bg-rose-600 text-white text-[10px] font-bold">
                                        ERROR
                                      </span>
                                    )}
                                    <span>{line.code || ' '}</span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: AI Code Review & Suggestions */}
              {modalTab === 'code_review' && (
                <div className="space-y-4">
                  {/* Top Banner / Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-950/80 border border-slate-800 rounded-xl">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gradient-to-r from-amber-500/20 to-rose-500/20 text-amber-300 font-semibold text-xs border border-amber-500/30">
                        <span>✨ Google Gemini</span>
                      </span>

                      {/* Dynamic Model Selector: gemini-2.5-flash-lite (Default) vs Gemini 3.8 Flash */}
                      <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700/80 rounded-lg px-2.5 py-1 shadow-inner">
                        <span className="text-slate-400 text-[11px] font-semibold">Model:</span>
                        <select
                          value={selectedModel}
                          onChange={(e) => {
                            const newModel = e.target.value;
                            setSelectedModel(newModel);
                            fetchAiReview(true, newModel);
                          }}
                          className="bg-transparent text-amber-300 text-xs font-mono font-medium focus:outline-none cursor-pointer"
                        >
                          <option value="gemini-2.5-flash-lite" className="bg-slate-900 text-slate-100">
                            gemini-2.5-flash-lite (Default)
                          </option>
                          <option value="gemini-3.8-flash" className="bg-slate-900 text-slate-100">
                            Gemini 3.8 Flash
                          </option>
                        </select>
                      </div>

                      {reviewCached ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[10px] font-mono">
                          ⚡ Cached (0 API calls)
                        </span>
                      ) : aiReview ? (
                        <span className="px-2 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/30 text-[10px] font-mono">
                          ✨ Active: {selectedModel}
                        </span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-2">
                      {aiReview && !showPrEditor && (
                        <button
                          type="button"
                          onClick={handleOpenPrEditor}
                          className="px-3 py-1 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-95 text-white text-xs font-semibold flex items-center gap-1.5 shadow transition"
                          title="Review and edit the suggested code, then raise a GitHub Pull Request"
                        >
                          <span>🚀 Raise GitHub PR</span>
                        </button>
                      )}
                      {aiReview && (
                        <button
                          type="button"
                          onClick={() => copyToClipboard(aiReview, 'ai-review')}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs transition"
                        >
                          {copiedKey === 'ai-review' ? '✓ Copied Review' : '⧉ Copy Review'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => fetchAiReview(true, selectedModel)}
                        disabled={loadingReview}
                        className="px-3 py-1 rounded bg-amber-600 hover:bg-amber-500 active:scale-95 text-white text-xs font-medium transition disabled:opacity-50 shadow"
                        title="Re-run review with chosen Gemini LLM"
                      >
                        {loadingReview ? 'Analyzing...' : '↻ Regenerate'}
                      </button>
                    </div>
                  </div>

                  {/* Body Content: PR Editor or AI Review */}
                  {showPrEditor ? (
                    <div className="bg-slate-950/80 border border-emerald-900/50 rounded-xl p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() => setShowPrEditor(false)}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs flex items-center gap-1"
                          >
                            ← Back to Review
                          </button>
                          <div>
                            <h3 className="text-sm font-bold text-white flex items-center gap-2">
                              <span>🚀 Raise a GitHub Pull Request</span>
                              <span className="text-[11px] font-normal text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20 font-mono">
                                {prBranchName || 'auto-generated'}
                              </span>
                            </h3>
                            <p className="text-slate-400 text-[11px]">
                              Review and edit the code below before committing to GitHub and opening a PR.
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleApplyAiFix}
                            className="px-2.5 py-1 rounded bg-emerald-950/50 hover:bg-emerald-900/60 text-emerald-300 border border-emerald-800/50 text-[11px] font-semibold transition flex items-center gap-1 shadow-sm"
                            title="Automatically apply the AI suggested fix into the full file"
                          >
                            ⚡ Apply AI Fix to File
                          </button>
                          <button
                            type="button"
                            onClick={handleInsertAiSnippet}
                            className="px-2.5 py-1 rounded bg-purple-950/40 hover:bg-purple-900/50 text-purple-300 border border-purple-800/40 text-[11px] font-medium transition"
                            title="Load only the suggested code snippet"
                          >
                            ✨ Load AI Snippet Only
                          </button>
                          <button
                            type="button"
                            onClick={handleResetOriginalCode}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-[11px] font-medium transition"
                            title="Reset editor to the original repo file content"
                          >
                            📄 Reset to Repo Code
                          </button>
                        </div>
                      </div>

                      {/* Branch & File inputs */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label className="block text-slate-400 mb-1 font-semibold">Target File in Repo:</label>
                          <input
                            type="text"
                            value={prFilePath}
                            onChange={(e) => setPrFilePath(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200 font-mono text-[11px] focus:outline-none focus:border-emerald-500"
                            placeholder="path/to/file.js"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1 font-semibold">New Branch Name:</label>
                          <input
                            type="text"
                            value={prBranchName}
                            onChange={(e) => setPrBranchName(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200 font-mono text-[11px] focus:outline-none focus:border-emerald-500"
                            placeholder="fix/inc-branch"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1 font-semibold">PR Title:</label>
                          <input
                            type="text"
                            value={prTitle}
                            onChange={(e) => setPrTitle(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-slate-200 text-xs focus:outline-none focus:border-emerald-500"
                            placeholder="fix(inc): description"
                          />
                        </div>
                      </div>

                      {/* Diff Status Banner */}
                      {isCodeChanged ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-emerald-950/30 border border-emerald-800/50 rounded-lg text-emerald-300 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                            <span className="font-semibold">Code Changes Detected:</span>
                            <span className="text-slate-300">
                              {prCodeContent ? prCodeContent.split('\n').length : 0} lines ({Math.abs((prCodeContent || '').length - (codeData?.fullContent || '').length)} chars difference vs repository)
                            </span>
                          </div>
                          <span className="text-[11px] text-emerald-400 font-mono">Ready to commit & open PR</span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-amber-950/40 border border-amber-800/60 rounded-lg text-amber-300 text-xs">
                          <div className="flex items-center gap-2">
                            <span>⚠️</span>
                            <span className="font-semibold">No Code Changes:</span>
                            <span className="text-slate-300">
                              Content is identical to the repository file (PR would show 0 files changed).
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleApplyAiFix}
                            className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/40 text-[11px] font-semibold transition"
                          >
                            ⚡ Click to Apply AI Fix
                          </button>
                        </div>
                      )}

                      {/* Code Editor */}
                      <div>
                        <div className="flex items-center justify-between text-slate-400 mb-1 font-semibold text-xs">
                          <span>Code to Commit (Editable):</span>
                          <span className="text-[11px] font-normal text-slate-500">
                            {prCodeContent ? prCodeContent.split('\n').length : 0} lines
                          </span>
                        </div>
                        <div className="relative rounded-xl border border-slate-700 bg-slate-950 overflow-hidden">
                          <textarea
                            value={prCodeContent}
                            onChange={(e) => setPrCodeContent(e.target.value)}
                            rows={16}
                            spellCheck="false"
                            className="w-full bg-slate-950 text-emerald-300 font-mono text-[12px] p-4 leading-relaxed focus:outline-none resize-y"
                            placeholder="Type or paste the updated code here..."
                          />
                        </div>
                      </div>

                      {/* PR Error */}
                      {prError && (
                        <div className="p-3 bg-rose-950/40 border border-rose-800/60 rounded-xl text-rose-300 text-xs">
                          <div className="font-bold flex items-center gap-1.5 mb-1">
                            <span>❌ Error Creating Pull Request:</span>
                          </div>
                          <div className="font-mono text-[11px] whitespace-pre-wrap">{prError}</div>
                        </div>
                      )}

                      {/* PR Success Result */}
                      {prResult && (
                        <div className="p-4 bg-emerald-950/40 border border-emerald-800/60 rounded-xl text-emerald-200 text-xs space-y-2">
                          <div className="font-bold text-emerald-300 text-sm flex items-center gap-2">
                            <span>🎉 Pull Request Created Successfully!</span>
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-xs">
                              PR #{prResult.prNumber}
                            </span>
                          </div>
                          <p className="text-slate-300">
                            Branch <code>{prResult.branch}</code> was created and committed to GitHub.
                          </p>
                          <div className="pt-1">
                            <a
                              href={prResult.prUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition shadow"
                            >
                              <span>View Pull Request #{prResult.prNumber} on GitHub ↗</span>
                            </a>
                          </div>
                        </div>
                      )}

                      {/* PR Footer Buttons */}
                      <div className="flex items-center justify-between pt-2">
                        <button
                          type="button"
                          onClick={() => setShowPrEditor(false)}
                          className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition"
                        >
                          Cancel / Back
                        </button>
                        <button
                          type="button"
                          onClick={handleCreatePr}
                          disabled={creatingPr || !isCodeChanged}
                          className={`px-5 py-2 rounded-lg font-bold text-xs flex items-center gap-2 shadow-lg transition ${
                            isCodeChanged && !creatingPr
                              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 active:scale-95 text-white cursor-pointer'
                              : 'bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed opacity-60'
                          }`}
                          title={!isCodeChanged ? 'Please make changes or click Apply AI Fix before raising PR' : 'Submit PR to GitHub'}
                        >
                          {creatingPr ? (
                            <>
                              <span className="animate-spin text-sm">⏳</span>
                              <span>Creating Branch & Opening PR...</span>
                            </>
                          ) : (
                            <>
                              <span>🚀 Raise Pull Request on GitHub</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : loadingReview ? (
                    <div className="py-16 text-center text-slate-400 space-y-3">
                      <div className="inline-block text-3xl animate-spin">✨</div>
                      <div className="text-sm font-medium text-slate-200">
                        Analyzing error & source code with Gemini 2.5 Flash Lite...
                      </div>
                      <p className="text-slate-500 text-xs max-w-sm mx-auto">
                        Evaluating stack trace, request method, and repository context to construct recommended code changes.
                      </p>
                    </div>
                  ) : reviewError ? (
                    <div className="bg-rose-950/20 border border-rose-900/40 p-6 rounded-xl text-center space-y-3">
                      <div className="text-rose-400 font-semibold text-sm">
                        Failed to generate AI Code Review
                      </div>
                      <p className="text-slate-400 text-xs max-w-md mx-auto whitespace-pre-wrap font-mono">
                        {reviewError}
                      </p>
                      <button
                        type="button"
                        onClick={() => fetchAiReview(true)}
                        className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
                      >
                        Try Again
                      </button>
                    </div>
                  ) : aiReview ? (
                    <>
                      {/* Previous PRs Banner inside Tab 4 */}
                      {incidentPrs.length > 0 && (
                        <div className="p-3 bg-slate-950/90 border border-emerald-900/40 rounded-xl space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-emerald-300 flex items-center gap-1.5">
                              <span>🚀 Previously Raised PRs ({incidentPrs.length}):</span>
                            </span>
                            <button
                              type="button"
                              onClick={() => setModalTab('pull_requests')}
                              className="text-[11px] text-emerald-400 hover:underline font-medium"
                            >
                              View All in PRs Tab ({incidentPrs.length}) →
                            </button>
                          </div>
                          <div className="space-y-1.5">
                            {incidentPrs.slice(0, 2).map((pr) => (
                              <div key={pr.id} className="flex items-center justify-between p-2 rounded bg-slate-900 border border-slate-800 text-xs">
                                <div className="flex items-center gap-2 truncate">
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold">
                                    PR #{pr.pr_number}
                                  </span>
                                  <span className="text-slate-200 truncate max-w-sm">{pr.pr_title}</span>
                                  <span className="text-slate-500 font-mono text-[10px]">({pr.branch_name})</span>
                                </div>
                                <a
                                  href={pr.pr_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-emerald-400 hover:text-emerald-300 font-semibold text-[11px] flex items-center gap-1 ml-2 whitespace-nowrap"
                                >
                                  View on GitHub ↗
                                </a>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="bg-slate-950/70 border border-slate-800 p-5 rounded-xl">
                        <MarkdownRenderer text={aiReview} />
                      </div>
                      <div className="flex items-center justify-between p-4 bg-gradient-to-r from-emerald-950/40 to-slate-900 border border-emerald-900/40 rounded-xl">
                        <div>
                          <div className="font-semibold text-white text-xs flex items-center gap-2">
                            <span>Ready to apply these suggestions?</span>
                            <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[10px]">
                              Interactive Code Editor
                            </span>
                          </div>
                          <div className="text-slate-400 text-[11px] mt-0.5">
                            You can review, edit, and adjust the code before raising a Pull Request against <code>main</code> on GitHub.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleOpenPrEditor}
                          className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center gap-1.5 shadow transition active:scale-95"
                        >
                          <span>🚀 Raise a PR with Code</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="py-16 text-center text-slate-400 space-y-3">
                      <p>Click below to analyze this incident with Google Gemini LLM.</p>
                      <button
                        type="button"
                        onClick={() => fetchAiReview(false)}
                        className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs transition"
                      >
                        Generate Code Review
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 5: Pull Requests History & Details */}
              {modalTab === 'pull_requests' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-950/80 border border-slate-800 rounded-xl">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white text-sm flex items-center gap-2">
                        <span>🚀 Pull Requests for INC-{activeIncident.id}</span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 font-mono text-xs border border-emerald-500/30">
                          {incidentPrs.length} PR{incidentPrs.length !== 1 ? 's' : ''}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => fetchIncidentPrs(activeIncident.id, true)}
                        disabled={loadingPrs || syncingPrs}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 border border-slate-700 text-xs font-medium transition disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                        title="Query GitHub API for current PR status (OPEN / MERGED / CLOSED) and update database"
                      >
                        <span className={syncingPrs ? 'animate-spin' : ''}>↻</span>
                        <span>{syncingPrs ? 'Fetching from GitHub...' : 'Fetch & Update Status from GitHub'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setModalTab('code_review');
                          handleOpenPrEditor();
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow transition active:scale-95"
                      >
                        <span>+ Raise New PR</span>
                      </button>
                    </div>
                  </div>

                  {/* Sync status toast/banner */}
                  {prSyncMsg && (
                    <div className="p-3 bg-emerald-950/40 border border-emerald-800/60 rounded-xl text-emerald-300 text-xs flex items-center justify-between shadow-sm animate-fadeIn">
                      <div className="flex items-center gap-2">
                        <span className="text-sm">✨</span>
                        <span className="font-medium">{prSyncMsg}</span>
                      </div>
                      <button onClick={() => setPrSyncMsg(null)} className="text-slate-400 hover:text-white text-xs font-bold px-1.5">✕</button>
                    </div>
                  )}

                  {loadingPrs ? (
                    <div className="py-16 text-center text-slate-400">
                      Loading Pull Requests from database...
                    </div>
                  ) : incidentPrs.length === 0 ? (
                    <div className="py-16 text-center text-slate-400 space-y-3 bg-slate-950/40 border border-slate-800 rounded-xl p-8">
                      <div className="text-3xl">🚀</div>
                      <div className="text-sm font-semibold text-slate-200">No Pull Requests Raised Yet</div>
                      <p className="text-xs text-slate-400 max-w-sm mx-auto">
                        You can generate an AI review using Google Gemini and raise a Pull Request with the proposed fix.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setModalTab('code_review');
                          if (!aiReview) fetchAiReview(false);
                          handleOpenPrEditor();
                        }}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition shadow"
                      >
                        Create First Pull Request
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/60">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-slate-800 bg-slate-950/90 text-slate-400 font-semibold uppercase text-[10px]">
                              <th className="py-3 px-4 w-24">PR #</th>
                              <th className="py-3 px-4">Pull Request Title</th>
                              <th className="py-3 px-4 w-44 font-mono">Branch</th>
                              <th className="py-3 px-4 w-28">Status</th>
                              <th className="py-3 px-4 w-40">Created At</th>
                              <th className="py-3 px-4 w-32 text-right">GitHub Link</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {incidentPrs.map((pr) => (
                              <tr key={pr.id} className="hover:bg-slate-900/60 transition">
                                <td className="py-3 px-4 font-mono font-bold text-emerald-400 whitespace-nowrap">
                                  #{pr.pr_number}
                                </td>
                                <td className="py-3 px-4">
                                  <div className="font-semibold text-slate-200 line-clamp-1">{pr.pr_title}</div>
                                  {pr.file_path && (
                                    <div className="text-[10px] text-slate-500 font-mono mt-0.5">{pr.file_path}</div>
                                  )}
                                </td>
                                <td className="py-3 px-4 font-mono text-[11px] text-slate-300 whitespace-nowrap">
                                  <div className="truncate max-w-[170px]" title={pr.branch_name}>
                                    {pr.branch_name}
                                  </div>
                                  <div className="text-[10px] text-slate-500">→ {pr.target_branch || 'main'}</div>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  {getPrStatusBadge(pr.status)}
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap text-slate-400 font-mono text-[11px]">
                                  {pr.created_at ? new Date(pr.created_at).toLocaleString() : 'N/A'}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <a
                                    href={pr.pr_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-600/40 text-[11px] font-semibold transition"
                                  >
                                    <span>View PR</span>
                                    <span>↗</span>
                                  </a>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="text-[11px] text-slate-500 flex items-center justify-between px-1">
                        <span>Database Table: <strong>incident_tracker.incident_pull_requests</strong></span>
                        <span>Linked via Foreign Key: <code>incident_id = {activeIncident.id}</code></span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Navigation & DB Footer */}
            <div className="flex items-center justify-between p-4 bg-slate-900 border border-slate-800 rounded-xl text-xs text-slate-400 shadow-lg">
              <button
                onClick={() => setActiveIncident(null)}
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
      )}
    </div>
  );
}

function getPrStatusBadge(status) {
  const s = (status || 'OPEN').toUpperCase();
  if (s === 'MERGED') {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-500/10 text-purple-300 border border-purple-500/30 inline-flex items-center gap-1 font-mono">
        <span className="w-1.5 h-1.5 rounded-full bg-purple-400"></span>
        <span>MERGED</span>
      </span>
    );
  }
  if (s === 'CLOSED') {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-300 border border-rose-500/30 inline-flex items-center gap-1 font-mono">
        <span className="w-1.5 h-1.5 rounded-full bg-rose-400"></span>
        <span>CLOSED</span>
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 inline-flex items-center gap-1 font-mono">
      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
      <span>OPEN</span>
    </span>
  );
}

function renderInlineFormatting(str) {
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

function MarkdownRenderer({ text }) {
  if (!text) return null;
  const parts = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-3 leading-relaxed text-xs">
      {parts.map((part, pIdx) => {
        if (part.startsWith('```')) {
          const match = part.match(/```([a-zA-Z0-9_\-\+]*)\n([\s\S]*?)```/);
          const lang = match ? match[1] : '';
          const code = match ? match[2] : part.slice(3, -3);
          return (
            <div key={pIdx} className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden font-mono text-[11px] my-3">
              <div className="px-3 py-1 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between text-slate-400 text-[10px]">
                <span className="font-semibold text-purple-300">{lang || 'code'}</span>
                <span className="text-slate-500">Suggested Fix</span>
              </div>
              <pre className="p-3 text-emerald-300 overflow-x-auto whitespace-pre leading-relaxed font-mono">
                {code}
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
