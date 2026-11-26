import React from 'react';
import { getMethodBadge } from './common/Badges.jsx';

export function IncidentsTable({
  incidents,
  applications = [],
  appFilter = 'ALL',
  setAppFilter,
  onNavigateToOnboard,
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

        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={onNavigateToOnboard}
            className="text-xs font-semibold px-3.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg transition shadow cursor-pointer"
          >
            + Onboard Application
          </button>

          <span className="flex items-center gap-2 text-xs font-mono text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-3 py-1.5 rounded-lg">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            Per-App Crons Active ({applications.filter(a => a.status === 'ACTIVE').length})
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
          {/* Application Name Filter */}
          <select
            value={appFilter}
            onChange={(e) => setAppFilter && setAppFilter(e.target.value)}
            className="bg-slate-900 border border-slate-800 text-xs px-3 py-1.5 rounded-lg text-sky-300 font-medium focus:outline-none focus:border-sky-500 cursor-pointer"
          >
            <option value="ALL">All Applications</option>
            {applications.map((app) => (
              <option key={app.app_name} value={app.app_name}>
                {app.display_name} ({app.app_name})
              </option>
            ))}
          </select>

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
