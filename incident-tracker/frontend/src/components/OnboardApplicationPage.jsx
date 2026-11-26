import React, { useState } from 'react';

const CRON_PRESETS = [
  { label: 'Every 1 minute', value: '* * * * *' },
  { label: 'Every 2 minutes', value: '*/2 * * * *' },
  { label: 'Every 5 minutes', value: '*/5 * * * *' },
  { label: 'Every 10 minutes', value: '*/10 * * * *' },
  { label: 'Every 15 minutes', value: '*/15 * * * *' },
  { label: 'Hourly (0 * * * *)', value: '0 * * * *' },
];

export default function OnboardApplicationPage({
  applications = [],
  onRefreshApps,
  onBackToIncidents,
  onFilterIncidentsByApp
}) {
  const [form, setForm] = useState({
    display_name: '',
    app_name: '',
    github_repo: 'timogodwin121999/incident_tracker',
    github_branch: 'main',
    cron_interval: '*/2 * * * *',
    alert_email: '',
    status: 'ACTIVE'
  });

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [busyAppId, setBusyAppId] = useState(null);
  const [scanNotice, setScanNotice] = useState(null);

  const handleDisplayNameChange = (val) => {
    const slug = val
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9\-_]/g, '');
    setForm(prev => ({
      ...prev,
      display_name: val,
      app_name: slug
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch('/api/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form)
      });
      const data = await res.json();

      if (data.success) {
        setFeedback({
          type: 'success',
          text: data.message || `Application "${form.app_name}" onboarded and Kibana updated automatically.`
        });
        setForm({
          display_name: '',
          app_name: '',
          github_repo: 'timogodwin121999/incident_tracker',
          github_branch: 'main',
          cron_interval: '*/2 * * * *',
          alert_email: '',
          status: 'ACTIVE'
        });
        await onRefreshApps();
      } else {
        setFeedback({ type: 'error', text: data.error || 'Failed to onboard application' });
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (app) => {
    const nextStatus = app.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setBusyAppId(app.id);
    try {
      const res = await fetch(`/api/applications/${app.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      const data = await res.json();
      if (data.success) {
        await onRefreshApps();
      }
    } catch (err) {
      console.error('Toggle status error:', err);
    } finally {
      setBusyAppId(null);
    }
  };

  const handleScanAppNow = async (app) => {
    setBusyAppId(app.id);
    setScanNotice(null);
    try {
      const res = await fetch(`/api/applications/${app.id}/scan?range=now-5m`, {
        method: 'POST'
      });
      const data = await res.json();
      setScanNotice({
        app_name: app.app_name,
        inserted: data.inserted || 0,
        totalHits: data.totalHits || 0,
        error: data.error || null
      });
      await onRefreshApps();
    } catch (err) {
      setScanNotice({ app_name: app.app_name, error: err.message });
    } finally {
      setBusyAppId(null);
    }
  };

  const handleDeleteApp = async (app) => {
    if (!window.confirm(`Remove application "${app.display_name}" (${app.app_name})?`)) return;
    setBusyAppId(app.id);
    try {
      const res = await fetch(`/api/applications/${app.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        await onRefreshApps();
      }
    } catch (err) {
      console.error('Delete app error:', err);
    } finally {
      setBusyAppId(null);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-3">
            Application Onboarding &amp; Cron Registry
            <span className="text-xs font-mono font-normal px-2.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/20 text-sky-400">
              Auto-Syncs Kibana &amp; Cron Jobs
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Register microservices with custom cron intervals. Each application scans only its own logs (`service.name`) and updates Kibana automatically.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <a
            href="http://localhost:5601/app/dashboards#/view/application-observability-dashboard"
            target="_blank"
            rel="noreferrer"
            className="text-xs font-semibold px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-sky-300 rounded-lg border border-slate-700 transition"
          >
            Open Kibana Dashboard ↗
          </a>
          <button
            onClick={onBackToIncidents}
            className="text-xs font-semibold px-4 py-1.5 bg-rose-600 hover:bg-rose-500 text-white rounded-lg transition cursor-pointer"
          >
            ← Back to Incidents
          </button>
        </div>
      </div>

      {/* Split Layout: Left Form + Right Running Applications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT SIDE: Onboarding Form */}
        <div className="lg:col-span-5 bg-slate-900/90 border border-slate-800 rounded-xl p-5 shadow-xl">
          <h2 className="text-base font-bold text-white mb-1 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-sky-400"></span>
            Onboard New Application
          </h2>
          <p className="text-xs text-slate-400 mb-4">
            Creates a MySQL entry, schedules its dedicated cron job, and emits a genesis log to Kibana.
          </p>

          {feedback && (
            <div
              className={`mb-4 p-3 rounded-lg text-xs border ${
                feedback.type === 'success'
                  ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                  : 'bg-rose-950/60 border-rose-500/40 text-rose-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Display Name *
              </label>
              <input
                type="text"
                required
                value={form.display_name}
                onChange={(e) => handleDisplayNameChange(e.target.value)}
                placeholder="e.g. Payment Network"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Application Name (`app_name` - Unique Slug) *
              </label>
              <input
                type="text"
                required
                value={form.app_name}
                onChange={(e) => setForm(prev => ({ ...prev, app_name: e.target.value }))}
                placeholder="e.g. payment-network"
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-sky-300 focus:outline-none focus:border-sky-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Matched strictly against Elasticsearch field <code className="text-slate-300">service.name</code>.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  GitHub Repository *
                </label>
                <input
                  type="text"
                  required
                  value={form.github_repo}
                  onChange={(e) => setForm(prev => ({ ...prev, github_repo: e.target.value }))}
                  placeholder="owner/repo"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Branch
                </label>
                <input
                  type="text"
                  value={form.github_branch}
                  onChange={(e) => setForm(prev => ({ ...prev, github_branch: e.target.value }))}
                  placeholder="main"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Cron Interval (`cron_interval`) *
              </label>
              <div className="grid grid-cols-2 gap-2 mb-2">
                <select
                  value={CRON_PRESETS.some(p => p.value === form.cron_interval) ? form.cron_interval : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') {
                      setForm(prev => ({ ...prev, cron_interval: e.target.value }));
                    }
                  }}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                >
                  {CRON_PRESETS.map(p => (
                    <option key={p.value} value={p.value}>{p.label}</option>
                  ))}
                  <option value="custom">Custom Cron</option>
                </select>
                <input
                  type="text"
                  required
                  value={form.cron_interval}
                  onChange={(e) => setForm(prev => ({ ...prev, cron_interval: e.target.value }))}
                  placeholder="*/2 * * * *"
                  className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-amber-300 focus:outline-none focus:border-sky-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Alert Email (Optional)
                </label>
                <input
                  type="email"
                  value={form.alert_email}
                  onChange={(e) => setForm(prev => ({ ...prev, alert_email: e.target.value }))}
                  placeholder="team@company.com"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Initial Status
                </label>
                <select
                  value={form.status}
                  onChange={(e) => setForm(prev => ({ ...prev, status: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="PAUSED">PAUSED</option>
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white rounded-lg text-xs font-bold shadow-lg transition disabled:opacity-50 cursor-pointer mt-2"
            >
              {submitting ? 'Onboarding & Syncing Kibana...' : '+ Onboard Application & Start Cron'}
            </button>
          </form>
        </div>

        {/* RIGHT SIDE: Running Applications & Status */}
        <div className="lg:col-span-7 bg-slate-900/90 border border-slate-800 rounded-xl p-5 shadow-xl">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                Running Applications &amp; Cron Status
                <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                  {applications.length} Total
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Active cron workers poll Elasticsearch strictly for each application&apos;s own error logs.
              </p>
            </div>
            <button
              onClick={onRefreshApps}
              className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg border border-slate-700 cursor-pointer"
            >
              Refresh
            </button>
          </div>

          {scanNotice && (
            <div className="mb-4 p-3 rounded-lg bg-slate-950 border border-sky-500/40 text-xs flex items-center justify-between">
              <div>
                <span className="text-sky-300 font-semibold">Scan completed for <code>{scanNotice.app_name}</code>:</span>{' '}
                {scanNotice.error ? (
                  <span className="text-rose-400">{scanNotice.error}</span>
                ) : (
                  <span className="text-emerald-400">
                    {scanNotice.totalHits} error log(s) found, {scanNotice.inserted} new incident(s) created.
                  </span>
                )}
              </div>
              <button onClick={() => setScanNotice(null)} className="text-slate-500 hover:text-slate-300 cursor-pointer">✕</button>
            </div>
          )}

          <div className="space-y-3">
            {applications.length === 0 ? (
              <div className="py-10 text-center text-slate-500 text-xs border border-dashed border-slate-800 rounded-lg">
                No applications onboarded yet. Use the form on the left to register one.
              </div>
            ) : (
              applications.map((app) => {
                const isActive = app.status === 'ACTIVE';
                const isBusy = busyAppId === app.id;
                return (
                  <div
                    key={app.id}
                    className={`p-4 rounded-xl border transition ${
                      isActive
                        ? 'bg-slate-950/80 border-emerald-500/30'
                        : 'bg-slate-950/40 border-slate-800 opacity-80'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-sm font-bold text-white">{app.display_name}</span>
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300">
                            {app.app_name}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded border ${
                              isActive
                                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-400'
                                : 'bg-amber-950/60 border-amber-500/40 text-amber-400'
                            }`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'}`}></span>
                            {app.status}
                          </span>
                        </div>

                        <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-[11px] text-slate-400">
                          <div>
                            Repo: <span className="font-mono text-slate-200">{app.github_repo}</span> ({app.github_branch})
                          </div>
                          <div>
                            Cron: <span className="font-mono text-amber-300">{app.cron_interval}</span>
                            {app.is_scheduled && <span className="ml-1.5 text-emerald-400">(Scheduled)</span>}
                          </div>
                          <div>
                            Last Scan:{' '}
                            <span className="text-slate-300">
                              {app.last_scanned_at ? new Date(app.last_scanned_at).toLocaleString() : 'Never'}
                            </span>
                          </div>
                          <div>
                            Scan Result:{' '}
                            <span className="font-mono text-slate-300">{app.last_scan_status || 'Pending'}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          onClick={() => onFilterIncidentsByApp(app.app_name)}
                          className="text-[11px] font-semibold px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-sky-300 rounded border border-slate-700 cursor-pointer"
                        >
                          Incidents
                        </button>
                        <button
                          onClick={() => handleScanAppNow(app)}
                          disabled={isBusy}
                          className="text-[11px] font-semibold px-2.5 py-1 bg-indigo-600/80 hover:bg-indigo-500 text-white rounded transition cursor-pointer disabled:opacity-50"
                        >
                          {isBusy ? '...' : 'Scan Now'}
                        </button>
                        <button
                          onClick={() => handleToggleStatus(app)}
                          disabled={isBusy}
                          className={`text-[11px] font-semibold px-2.5 py-1 rounded border transition cursor-pointer disabled:opacity-50 ${
                            isActive
                              ? 'bg-amber-950/60 hover:bg-amber-900/60 border-amber-500/40 text-amber-300'
                              : 'bg-emerald-950/60 hover:bg-emerald-900/60 border-emerald-500/40 text-emerald-300'
                          }`}
                        >
                          {isActive ? 'Pause' : 'Resume'}
                        </button>
                        <button
                          onClick={() => handleDeleteApp(app)}
                          disabled={isBusy}
                          className="text-[11px] font-semibold px-2 py-1 bg-rose-950/50 hover:bg-rose-900/60 text-rose-300 rounded border border-rose-500/30 cursor-pointer disabled:opacity-50"
                          title="Delete application"
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
