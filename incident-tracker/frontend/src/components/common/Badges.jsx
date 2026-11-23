import React from 'react';

export function getLogLevelBadge(level) {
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
}

export function getMethodBadge(method) {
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
}

export function getPrStatusBadge(status) {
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

export function getIncidentStatusBadge(status) {
  const s = (status || 'OPEN').toUpperCase();
  if (s === 'PR_RAISED') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/40 inline-flex items-center gap-1 font-mono">
        <span>🚀</span>
        <span>PR_RAISED</span>
      </span>
    );
  }
  if (s === 'RESOLVED') {
    return (
      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 inline-flex items-center gap-1 font-mono">
        <span>✓</span>
        <span>RESOLVED</span>
      </span>
    );
  }
  return (
    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/10 text-rose-400 border border-rose-500/30 inline-flex items-center gap-1 font-mono">
      <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-pulse"></span>
      <span>OPEN</span>
    </span>
  );
}
