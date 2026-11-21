import React, { useState, useEffect } from 'react';

export default function App() {
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [activeIncident, setActiveIncident] = useState(null); // Dialog box state
  const [modalTab, setModalTab] = useState('details'); // 'details' | 'correlation_logs' | 'github_code'
  const [correlationLogs, setCorrelationLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [codeData, setCodeData] = useState(null);
  const [loadingCode, setLoadingCode] = useState(false);
  const [showFullCode, setShowFullCode] = useState(false);
  const [expandedLogId, setExpandedLogId] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [filter, setFilter] = useState('ALL');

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
    <div className="w-full min-h-screen bg-slate-950 text-slate-100 font-sans p-6">
      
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
                    INC-{inc.id}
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

      {/* Details Dialog Box Modal with Tabs */}
      {activeIncident && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fadeIn"
          onClick={() => setActiveIncident(null)}
        >
          <div 
            className="w-full max-w-4xl max-h-[88vh] bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Dialog Header */}
            <div className="px-6 py-4 border-b border-slate-800 bg-slate-950/70">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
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

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => handleStatusToggle(activeIncident.id, activeIncident.status)}
                    className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700"
                  >
                    Mark as {activeIncident.status === 'OPEN' ? 'RESOLVED' : 'OPEN'}
                  </button>
                  <button
                    onClick={() => setActiveIncident(null)}
                    className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 text-lg"
                  >
                    ✕
                  </button>
                </div>
              </div>

              {/* Tabs Bar */}
              <div className="flex items-center gap-2 mt-4 border-t border-slate-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setModalTab('details')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-2 ${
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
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
              </div>
            </div>

            {/* Dialog Content Area */}
            <div className="p-6 space-y-4 overflow-y-auto text-xs flex-1">
              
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
            </div>

            {/* Dialog Footer */}
            <div className="px-6 py-3 border-t border-slate-800 bg-slate-950/70 flex items-center justify-between text-xs text-slate-400">
              <span>Database: <strong>incident_tracker.incidents</strong></span>
              <button
                onClick={() => setActiveIncident(null)}
                className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
