import React from 'react';
import { getMethodBadge } from './common/Badges.jsx';

export function IncidentsTable({
  incidents,
  loading,
  scanning,
  filter,
  setFilter,
  search,
  setSearch,
  page,
  setPage,
  limit,
  setLimit,
  total,
  handleScanNow,
  handleClearAll,
  handleStatusToggle,
  onSelectIncident
}) {
  const [simLoading, setSimLoading] = React.useState(false);
  const [simResult, setSimResult] = React.useState(null);

  const triggerFault = async (scenarioKey) => {
    setSimLoading(true);
    setSimResult(null);
    const headersMap = {
      cascade: 'helper-db',
      middleware: 'middleware-corrupt-context',
      dual_bug: 'service-fail,cleanup-fail'
    };
    const titles = {
      cascade: 'Catch-and-Rethrow Cascade (2 Errors, 1 Root Cause)',
      middleware: 'Silent Middleware Mutation -> Downstream Crash',
      dual_bug: 'Primary Failure + Broken Cleanup Handler (2 Bugs)'
    };
    const correlationId = `sim-tracker-${scenarioKey}-${Date.now()}`;
    const apiTarget = 'http://127.0.0.1:3013/api/users';

    try {
      const res = await fetch(apiTarget, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-correlation-id': correlationId,
          'x-request-id': correlationId,
          'x-simulate-error': headersMap[scenarioKey]
        },
        body: JSON.stringify({
          name: `Cascading Simulator (${scenarioKey})`,
          email: `tracker_sim_${Date.now()}@test.org`
        })
      });
      const data = await res.json().catch(() => ({}));
      setSimResult({
        scenario: titles[scenarioKey],
        status: res.status,
        correlationId,
        error: data.error || 'Server error triggered'
      });
    } catch (e) {
      setSimResult({
        scenario: titles[scenarioKey],
        status: 500,
        correlationId,
        error: e.message
      });
    } finally {
      setSimLoading(false);
    }
  };

  const filteredIncidents = incidents.filter(inc => {
    if (filter === 'ALL') return true;
    return inc.status === filter;
  });

  const totalPages = Math.ceil(total / limit) || 1;

  return (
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
            className="text-xs font-semibold px-4 py-1.5 bg-rose-600 hover:bg-rose-500 active:scale-95 text-white rounded-lg transition disabled:opacity-50 cursor-pointer"
          >
            {scanning ? 'Scanning...' : 'Scan Now'}
          </button>

          <button
            onClick={handleClearAll}
            className="text-xs font-semibold px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg transition border border-slate-700 cursor-pointer"
            title="Empty incident_tracker DB"
          >
            Clear DB
          </button>
        </div>
      </div>

      {/* Multi-Function Fault Injection & Cascading Error Simulator Panel */}
      <div className="w-full bg-slate-900/90 border border-emerald-500/30 rounded-xl p-4 mb-5 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2">
            <span className="text-emerald-400 font-bold text-sm flex items-center gap-2">
              ⚡ Multi-Function Fault Injection & Cascading Error Simulator
            </span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-800/40">
              4-Layer Architecture
            </span>
          </div>
          <span className="text-[11px] text-slate-400">
            Fires to <code className="text-sky-300">kibana-demo-api:3013 /api/users</code>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Scenario 1 */}
          <div className="bg-slate-950/70 border border-rose-500/30 rounded-lg p-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-rose-400">1. Catch-and-Rethrow Cascade</span>
                <span className="text-[10px] font-bold bg-rose-500/20 text-rose-300 px-1.5 py-0.5 rounded">2 Errors</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed mb-2">
                Deepest layer (<code className="text-rose-300">user.helper.js</code>) throws DB error. Upper layer (<code className="text-rose-300">user.service.js</code>) catches it & logs symptom under same correlationId.
              </p>
            </div>
            <button
              onClick={() => triggerFault('cascade')}
              disabled={simLoading}
              className="w-full py-1.5 px-3 bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-500 hover:to-rose-600 text-white rounded text-xs font-semibold shadow transition disabled:opacity-50 cursor-pointer"
            >
              {simLoading ? 'Triggering...' : 'Trigger Cascade ⚡'}
            </button>
          </div>

          {/* Scenario 2 */}
          <div className="bg-slate-950/70 border border-amber-500/30 rounded-lg p-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-amber-400">2. Silent Middleware Mutation</span>
                <span className="text-[10px] font-bold bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded">Context Crash</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed mb-2">
                Middleware (<code className="text-amber-300">contextMiddleware.js</code>) mutates context without throwing. Downstream service crashes with TypeError reading user context.
              </p>
            </div>
            <button
              onClick={() => triggerFault('middleware')}
              disabled={simLoading}
              className="w-full py-1.5 px-3 bg-gradient-to-r from-amber-600 to-amber-700 hover:from-amber-500 hover:to-amber-600 text-white rounded text-xs font-semibold shadow transition disabled:opacity-50 cursor-pointer"
            >
              {simLoading ? 'Triggering...' : 'Trigger Middleware Crash ⚡'}
            </button>
          </div>

          {/* Scenario 3 */}
          <div className="bg-slate-950/70 border border-purple-500/30 rounded-lg p-3 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-purple-400">3. Primary + Broken Cleanup</span>
                <span className="text-[10px] font-bold bg-purple-500/20 text-purple-300 px-1.5 py-0.5 rounded">2 Distinct Bugs</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed mb-2">
                Service fails (Error #1). Inside catch, cleanup alert routine (<code className="text-purple-300">user.helper.js</code>) also fails (Error #2) under same correlationId.
              </p>
            </div>
            <button
              onClick={() => triggerFault('dual_bug')}
              disabled={simLoading}
              className="w-full py-1.5 px-3 bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-500 hover:to-purple-600 text-white rounded text-xs font-semibold shadow transition disabled:opacity-50 cursor-pointer"
            >
              {simLoading ? 'Triggering...' : 'Trigger Dual Bug ⚡'}
            </button>
          </div>
        </div>

        {/* Live Feedback banner */}
        {simResult && (
          <div className="mt-3 p-3 rounded-lg bg-slate-950 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <div className="text-emerald-400 font-semibold mb-0.5">
                ✓ Injected: {simResult.scenario} (HTTP {simResult.status})
              </div>
              <div className="text-slate-400 font-mono text-[11px]">
                Correlation ID: <span className="text-sky-300">{simResult.correlationId}</span> &bull; Error: <span className="text-rose-400">{simResult.error}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleScanNow}
                disabled={scanning}
                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded font-bold shadow text-xs transition cursor-pointer"
              >
                {scanning ? 'Scanning...' : '⚡ Scan with Gemini Now'}
              </button>
              <button
                onClick={() => setSimResult(null)}
                className="text-slate-500 hover:text-slate-300 text-xs px-2 py-1 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Filter and stats bar */}
      <div className="w-full flex flex-wrap items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-400">Total: <strong className="text-slate-200">{incidents.length}</strong></span>
          <span className="text-slate-500">•</span>
          <span className="text-rose-400">Open: <strong>{incidents.filter(i => i.status === 'OPEN').length}</strong></span>
          <span className="text-slate-500">•</span>
          <span className="text-purple-400">PR Raised: <strong>{incidents.filter(i => i.status === 'PR_RAISED').length}</strong></span>
          <span className="text-slate-500">•</span>
          <span className="text-emerald-400">Resolved: <strong>{incidents.filter(i => i.status === 'RESOLVED').length}</strong></span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Status filters */}
          <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-xs">
            {['ALL', 'OPEN', 'PR_RAISED', 'RESOLVED'].map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1 rounded-md font-medium transition cursor-pointer ${
                  filter === f
                    ? 'bg-slate-800 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {f === 'PR_RAISED' ? 'PR Raised' : f}
              </button>
            ))}
          </div>

          {/* Search box */}
          <input
            type="text"
            placeholder="Search message, service..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="bg-slate-900 border border-slate-800 text-xs px-3 py-1.5 rounded-lg text-slate-200 placeholder-slate-500 focus:outline-none focus:border-rose-500 w-56"
          />

          {/* Limit selector */}
          <select
            value={limit}
            onChange={(e) => {
              setLimit(Number(e.target.value));
              setPage(1);
            }}
            className="bg-slate-900 border border-slate-800 text-xs px-2.5 py-1.5 rounded-lg text-slate-300 focus:outline-none cursor-pointer"
          >
            <option value={20}>20 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
          </select>
        </div>
      </div>

      {/* Incidents Table Container */}
      <div className="w-full overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50 shadow-xl">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/90 text-slate-400 font-mono text-[11px] select-none">
              <th className="py-3 px-4 w-16">ID</th>
              <th className="py-3 px-4 w-20">METHOD</th>
              <th className="py-3 px-4 w-40">SERVICE</th>
              <th className="py-3 px-4">ERROR / MESSAGE</th>
              <th className="py-3 px-4 w-48">CORRELATION ID</th>
              <th className="py-3 px-4 w-36">TIMESTAMP</th>
              <th className="py-3 px-4 w-28">STATUS</th>
              <th className="py-3 px-4 w-20 text-right">ACTION</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-850">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-400">
                  <div className="inline-block animate-spin rounded-full h-6 w-6 border-t-2 border-b-2 border-rose-500 mb-2"></div>
                  <div>Loading incidents from MySQL...</div>
                </td>
              </tr>
            ) : filteredIncidents.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-400">
                  <div className="text-slate-500 text-sm mb-1">No incidents found</div>
                  <div className="text-slate-600 text-xs">
                    {search ? 'Try clearing your search query' : 'No errors logged in the past scanning window'}
                  </div>
                </td>
              </tr>
            ) : (
              filteredIncidents.map((inc) => (
                <tr
                  key={inc.id}
                  onClick={() => onSelectIncident(inc)}
                  className="hover:bg-slate-800/40 transition cursor-pointer group"
                >
                  {/* ID */}
                  <td className="py-3.5 px-4 font-mono font-bold text-rose-400 whitespace-nowrap">
                    INC-{inc.id}
                  </td>

                  {/* HTTP Method */}
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    {getMethodBadge(inc.http_method)}
                  </td>

                  {/* Service */}
                  <td className="py-3.5 px-4 font-mono text-slate-300 whitespace-nowrap">
                    {inc.service_name || 'user-management-api'}
                  </td>

                  {/* Message snippet */}
                  <td className="py-3.5 px-4 max-w-md">
                    <div className="font-semibold text-slate-200 line-clamp-1 group-hover:text-rose-300 transition">
                      {inc.error_message || inc.message}
                    </div>
                    {inc.stack_trace && (
                      <div className="text-[10px] text-slate-500 font-mono line-clamp-1 mt-0.5">
                        {inc.stack_trace.split('\n')[0]}
                      </div>
                    )}
                  </td>

                  {/* Correlation ID */}
                  <td className="py-3.5 px-4 font-mono text-slate-400 whitespace-nowrap text-[11px]">
                    <span className="bg-slate-950/60 px-2 py-0.5 rounded border border-slate-800/80">
                      {inc.correlation_id}
                    </span>
                  </td>

                  {/* Date Time */}
                  <td className="py-3.5 px-4 font-mono text-slate-400 whitespace-nowrap text-[11px]">
                    <div>{new Date(inc.date_time).toLocaleDateString()}</div>
                    <div className="text-slate-500 text-[10px]">{new Date(inc.date_time).toLocaleTimeString()}</div>
                  </td>

                  {/* Status Toggle */}
                  <td className="py-3.5 px-4 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => handleStatusToggle(inc.id, inc.status)}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition cursor-pointer inline-flex items-center gap-1 ${
                        inc.status === 'OPEN'
                          ? 'bg-rose-500/10 text-rose-400 border-rose-500/30 hover:bg-rose-500/20'
                          : inc.status === 'PR_RAISED'
                          ? 'bg-purple-500/15 text-purple-300 border-purple-500/40 hover:bg-purple-500/25'
                          : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                      }`}
                      title={`Current status: ${inc.status}. Click to toggle.`}
                    >
                      {inc.status === 'PR_RAISED' ? '🚀 PR_RAISED' : inc.status === 'RESOLVED' ? '✓ RESOLVED' : '● OPEN'}
                    </button>
                  </td>

                  {/* Details Button */}
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectIncident(inc);
                      }}
                      className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium border border-slate-700 transition cursor-pointer"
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

      {/* Pagination Footer */}
      <div className="w-full flex items-center justify-between text-xs text-slate-400 mt-4">
        <div>
          Showing {filteredIncidents.length} of {total} incidents
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPage(Math.max(1, page - 1))}
            disabled={page <= 1}
            className="px-3 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300 disabled:opacity-40 transition cursor-pointer"
          >
            Previous
          </button>
          <span className="font-mono text-slate-300">
            Page {page} of {totalPages}
          </span>
          <button
            onClick={() => setPage(Math.min(totalPages, page + 1))}
            disabled={page >= totalPages}
            className="px-3 py-1 rounded bg-slate-900 border border-slate-800 text-slate-300 disabled:opacity-40 transition cursor-pointer"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

export default IncidentsTable;
