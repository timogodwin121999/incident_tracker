import React, { useState, useEffect } from 'react';
import userApi from './services/api';

// Realistic real-life error options
const REAL_LIFE_ERROR_OPTIONS = [
  { id: 'mysql_connection_refused', label: 'MySQL Connection Refused (Can\'t reach port 3306 - 503)', defaultStatus: 503 },
  { id: 'db_deadlock_timeout', label: 'Database Deadlock: Lock wait timeout exceeded (1213 - 500)', defaultStatus: 500 },
  { id: 'unhandled_type_error', label: 'Unhandled TypeError: Cannot read property of undefined (500)', defaultStatus: 500 },
  { id: 'gateway_timeout', label: 'Gateway Timeout: External API deadline exceeded (504)', defaultStatus: 504 },
  { id: 'redis_econnrefused', label: 'Service Unavailable: Redis session cache offline (503)', defaultStatus: 503 },
  { id: 'memory_out_of_heap', label: 'Fatal Error: JavaScript heap out of memory (500)', defaultStatus: 500 },
  { id: 'jwt_expired_invalid', label: 'Auth Failure: JsonWebToken invalid signature (500)', defaultStatus: 500 },
  { id: 'custom', label: 'Custom Error Message (User Defined)', defaultStatus: 500 }
];

export default function App() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [lastCorrelationId, setLastCorrelationId] = useState(null);
  const [lastAction, setLastAction] = useState(null);

  // Search by ID state
  const [searchId, setSearchId] = useState('');
  const [viewUser, setViewUser] = useState(null);

  // Modal states
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState('correct'); // 'correct' | 'error'
  const [editUser, setEditUser] = useState(null);
  const [editMode, setEditMode] = useState('correct'); // 'correct' | 'error'
  const [deleteConfirmUser, setDeleteConfirmUser] = useState(null);
  const [deleteMode, setDeleteMode] = useState('correct'); // 'correct' | 'error'

  // Form states
  const [formData, setFormData] = useState({ name: '', email: '' });
  const [toast, setToast] = useState(null);
  const [copied, setCopied] = useState(false);

  // Simulator Tab: 'GET' | 'POST' | 'PUT' | 'DELETE'
  const [simMethod, setSimMethod] = useState('POST');
  const [simMode, setSimMode] = useState('error'); // 'correct' | 'error'
  const [simScenario, setSimScenario] = useState('mysql_connection_refused');
  const [simTargetId, setSimTargetId] = useState('1');
  const [simCustomError, setSimCustomError] = useState('');
  const [simCustomStatus, setSimCustomStatus] = useState('500');

  // Payload for POST and PUT
  const [simPayload, setSimPayload] = useState(JSON.stringify({
    name: "Samantha Reed",
    email: "samantha.reed@example.com",
    department: "Cloud Architecture",
    plan: "enterprise"
  }, null, 2));

  const [simulating, setSimulating] = useState(false);
  const [lastSimulationResult, setLastSimulationResult] = useState(null);

  // Multi-Function Fault Injection & Cascading Simulator State
  const [cascadingLoading, setCascadingLoading] = useState(false);
  const [cascadingResult, setCascadingResult] = useState(null);
  const [customFaultInput, setCustomFaultInput] = useState('helper-db,cleanup-fail');

  const handleTriggerCascading = async (scenarioKey) => {
    setCascadingLoading(true);
    const scenarioLabels = {
      cascade: 'Catch-and-Rethrow Cascade (2 Error Logs, 1 Root Cause)',
      middleware: 'Silent Middleware Mutation -> Downstream Crash',
      dual_bug: 'Primary Failure + Broken Cleanup Handler (2 Distinct Bugs)',
      custom: `Custom Fault Combination [${customFaultInput}]`
    };
    const rootCauses = {
      cascade: 'src/helpers/user.helper.js -> insertUserRecord (Helper DB Throws)',
      middleware: 'src/middleware/contextMiddleware.js (Silently Strips Context)',
      dual_bug: 'src/services/user.service.js & src/helpers/user.helper.js (Dual Failure)',
      custom: `Custom active steps: ${customFaultInput}`
    };
    const symptoms = {
      cascade: 'src/services/user.service.js -> createUser (Catches & Logs Cascading Error #2)',
      middleware: 'src/services/user.service.js -> createUser (Crashes with TypeError on context.user)',
      dual_bug: 'Both primary registration & rollback alert helper fail independently',
      custom: 'Executed according to matched step names'
    };
    const expectedErrors = {
      cascade: 2,
      middleware: 1,
      dual_bug: 2,
      custom: customFaultInput.split(',').filter(Boolean).length
    };

    setLastAction(`⚡ Cascading Fault: ${scenarioLabels[scenarioKey]}`);

    try {
      const res = await userApi.simulateCascadingFault(scenarioKey, customFaultInput);
      setLastCorrelationId(res.correlationId);
      setCascadingResult({
        scenario: scenarioLabels[scenarioKey],
        scenarioKey,
        correlationId: res.correlationId,
        status: res.status,
        duration: res.duration,
        success: res.success,
        error: res.error,
        rootCause: rootCauses[scenarioKey],
        symptom: symptoms[scenarioKey],
        expectedErrors: expectedErrors[scenarioKey]
      });
      showToast(`Triggered: ${scenarioLabels[scenarioKey]}`, 'error');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setCascadingLoading(false);
    }
  };

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    showToast('Correlation ID copied to clipboard!', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  // 1. Fetch All Users
  const loadUsers = async () => {
    setLoading(true);
    setLastAction('GET /api/users (Fetch All)');
    const res = await userApi.getAllUsers();
    setLastCorrelationId(res.correlationId);
    setLoading(false);

    if (res.success) {
      setUsers(res.data);
    } else {
      showToast(res.error, 'error');
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  // 2. Create User (Modal)
  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.email.trim()) {
      showToast('Name and email are required', 'error');
      return;
    }

    setLastAction(`POST /api/users [${createMode.toUpperCase()}]`);
    const res = await userApi.createUser(formData, createMode);
    setLastCorrelationId(res.correlationId);

    if (res.success) {
      showToast(`User '${res.data.name}' created! (Logged INFO: 201)`, 'success');
      setIsCreateOpen(false);
      setFormData({ name: '', email: '' });
      loadUsers();
    } else {
      showToast(`Create Failed as requested! (Logged ERROR: ${res.status || 500})`, 'error');
      setIsCreateOpen(false);
    }
  };

  // 3. Edit User (Modal) with Decision
  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editUser) return;

    setLastAction(`PUT /api/users/${editUser.id} [${editMode.toUpperCase()}]`);
    const res = await userApi.updateUser(editUser.id, {
      name: formData.name,
      email: formData.email,
    }, editMode);
    setLastCorrelationId(res.correlationId);

    if (res.success) {
      showToast(`User ID ${editUser.id} updated! (Logged INFO: 200)`, 'success');
      setEditUser(null);
      setFormData({ name: '', email: '' });
      loadUsers();
    } else {
      showToast(`Update Failed as requested! (Logged ERROR: ${res.status || 500})`, 'error');
      setEditUser(null);
    }
  };

  // 4. Delete User (Modal) with Decision
  const handleDeleteConfirm = async () => {
    if (!deleteConfirmUser) return;

    setLastAction(`DELETE /api/users/${deleteConfirmUser.id} [${deleteMode.toUpperCase()}]`);
    const res = await userApi.deleteUser(deleteConfirmUser.id, deleteMode);
    setLastCorrelationId(res.correlationId);

    if (res.success) {
      showToast(`User #${deleteConfirmUser.id} deleted! (Logged INFO: 200)`, 'success');
      setDeleteConfirmUser(null);
      loadUsers();
    } else {
      showToast(`Delete Failed as requested! (Logged ERROR: ${res.status || 500})`, 'error');
      setDeleteConfirmUser(null);
    }
  };

  // 5. Main Unified Simulator Execution (GET / POST / PUT / DELETE)
  const handleExecuteSimulation = async () => {
    setSimulating(true);
    const actionLabel = `${simMethod} /api/simulate/${simMethod.toLowerCase()} [${simMode.toUpperCase()}]`;
    setLastAction(actionLabel);

    let parsedPayload = {};
    if (simMethod === 'POST' || simMethod === 'PUT') {
      try {
        parsedPayload = JSON.parse(simPayload);
      } catch {
        showToast('Invalid JSON in payload', 'error');
        setSimulating(false);
        return;
      }
    }

    try {
      let res;
      const errorMsg = simScenario === 'custom' ? simCustomError.trim() : undefined;
      const statusNum = parseInt(simCustomStatus || '500', 10);

      if (simMethod === 'GET') {
        res = await userApi.simulateCustomGet({
          targetId: simTargetId.trim() || undefined,
          mode: simMode,
          scenario: simScenario,
          errorMessage: errorMsg,
          statusCode: statusNum
        });
      } else if (simMethod === 'POST') {
        res = await userApi.simulateCustomPost({
          payload: parsedPayload,
          mode: simMode,
          scenario: simScenario,
          errorMessage: errorMsg,
          statusCode: statusNum
        });
      } else if (simMethod === 'PUT') {
        res = await userApi.simulateCustomPut(simTargetId.trim() || '1', {
          payload: parsedPayload,
          mode: simMode,
          scenario: simScenario,
          errorMessage: errorMsg,
          statusCode: statusNum
        });
      } else if (simMethod === 'DELETE') {
        res = await userApi.simulateCustomDelete(simTargetId.trim() || '1', {
          mode: simMode,
          scenario: simScenario,
          errorMessage: errorMsg,
          statusCode: statusNum
        });
      }

      setLastCorrelationId(res.correlationId);
      setLastSimulationResult(res);

      if (simMode === 'correct') {
        showToast(`${simMethod} Succeeded! Logged INFO (${res.status || 200} OK)`, 'success');
      } else {
        showToast(`${simMethod} Produced Error Log! (${res.status || 500} ERROR)`, 'error');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSimulating(false);
    }
  };

  return (
    <div className="app-container">
      {/* Header */}
      <header className="app-header">
        <div>
          <h1 className="brand-title">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#6366f1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <polyline points="16 11 18 13 22 9"></polyline>
            </svg>
            🌐 Network Operations
          </h1>
          <p className="brand-subtitle">
            Service: <strong style={{ color: '#38bdf8' }}>network-operations</strong> • DB: network_operations • API (Port 3013) • UI (Port 3012)
          </p>
        </div>

        <div className="header-badges" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
          <span className="badge pulse">API: 3013</span>
          <span className="badge">UI: 3012</span>
          <a
            href="http://127.0.0.1:3010"
            target="_blank"
            rel="noreferrer"
            className="badge kibana-btn"
            style={{ background: 'rgba(244, 63, 94, 0.2)', borderColor: 'rgba(244, 63, 94, 0.4)', color: '#fda4af' }}
            title="Open Incident Tracker UI"
          >
            Incident Tracker (3010) ↗
          </a>
          <a
            href="http://localhost:5601/app/discover"
            target="_blank"
            rel="noreferrer"
            className="badge kibana-btn"
            title="Open Kibana Discover in new tab"
          >
            Open Kibana Discover ↗
          </a>
        </div>
      </header>

      {/* MULTI-FUNCTION FAULT INJECTION & CASCADING ERROR SIMULATOR */}
      <section className="observability-card" style={{ borderColor: 'rgba(16, 185, 129, 0.45)', background: 'linear-gradient(180deg, rgba(16, 185, 129, 0.05) 0%, rgba(15, 23, 42, 0.95) 100%)', boxShadow: '0 10px 30px rgba(0,0,0,0.4)', marginBottom: '1.25rem' }}>
        <div className="obs-header" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <span style={{ fontSize: '1rem', fontWeight: 800, color: '#34d399', letterSpacing: '-0.2px' }}>
              ⚡ Multi-Function Fault Injection & Cascading Error Simulator
            </span>
            <span className="badge" style={{ background: 'rgba(16, 185, 129, 0.15)', borderColor: 'rgba(16, 185, 129, 0.3)', color: '#6ee7b7', fontSize: '0.7rem' }}>
              4-Layer Stack
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.7rem', color: '#94a3b8', background: 'rgba(0,0,0,0.3)', padding: '0.2rem 0.5rem', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
              Target: <code style={{ color: '#38bdf8' }}>POST /api/users</code>
            </span>
            <span style={{ fontSize: '0.7rem', color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '0.2rem 0.5rem', borderRadius: '4px', border: '1px solid rgba(16, 185, 129, 0.3)' }}>
              Safety Guardrail Active
            </span>
          </div>
        </div>

        <div style={{ padding: '0.4rem 0 0.8rem 0', fontSize: '0.78rem', color: '#94a3b8', lineHeight: 1.5 }}>
          Simulates realistic cascading errors across multiple architectural layers under a single <code style={{ color: '#f8fafc' }}>correlationId</code>. Test how Kibana groups multi-error chains and verify our 1-minute Gemini incident cron isolates the true root cause.
        </div>

        {/* 3 Interactive Scenario Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.85rem', marginTop: '0.25rem' }}>
          
          {/* Scenario 1 */}
          <div style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(244, 63, 94, 0.3)', borderRadius: '10px', padding: '0.85rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <span style={{ fontWeight: 700, fontSize: '0.82rem', color: '#f43f5e' }}>1. Catch-and-Rethrow Cascade</span>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, background: 'rgba(244, 63, 94, 0.2)', color: '#fda4af', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>2 ERROR Logs</span>
              </div>
              <div style={{ fontSize: '0.73rem', color: '#cbd5e1', marginBottom: '0.4rem', lineHeight: 1.4 }}>
                Deepest layer (<code style={{ color: '#fda4af' }}>user.helper.js</code>) throws DB error. Upper layer (<code style={{ color: '#fda4af' }}>user.service.js</code>) catches it & logs cascading symptom with same correlationId.
              </div>
              <div style={{ fontSize: '0.68rem', color: '#94a3b8', background: 'rgba(255,255,255,0.03)', padding: '0.35rem', borderRadius: '6px', marginBottom: '0.6rem' }}>
                Header: <code style={{ color: '#38bdf8' }}>x-simulate-error: helper-db</code>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleTriggerCascading('cascade')}
              disabled={cascadingLoading}
              style={{
                width: '100%',
                padding: '0.5rem',
                borderRadius: '6px',
                border: 'none',
                fontWeight: 700,
                fontSize: '0.75rem',
                cursor: 'pointer',
                background: 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)',
                color: '#ffffff',
                boxShadow: '0 4px 12px rgba(225, 29, 72, 0.35)',
                transition: 'all 0.2s',
                opacity: cascadingLoading ? 0.6 : 1
              }}
            >
              {cascadingLoading ? 'Executing...' : 'Trigger Catch-and-Rethrow Cascade ⚡'}
            </button>
          </div>

          {/* Scenario 2 */}
          <div style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '10px', padding: '0.85rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <span style={{ fontWeight: 700, fontSize: '0.82rem', color: '#f59e0b' }}>2. Silent Middleware Mutation</span>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, background: 'rgba(245, 158, 11, 0.2)', color: '#fde68a', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>Downstream Crash</span>
              </div>
              <div style={{ fontSize: '0.73rem', color: '#cbd5e1', marginBottom: '0.4rem', lineHeight: 1.4 }}>
                Middleware (<code style={{ color: '#fde68a' }}>contextMiddleware.js</code>) silently corrupts security context without throwing. Downstream service crashes with TypeError trying to read user context.
              </div>
              <div style={{ fontSize: '0.68rem', color: '#94a3b8', background: 'rgba(255,255,255,0.03)', padding: '0.35rem', borderRadius: '6px', marginBottom: '0.6rem' }}>
                Header: <code style={{ color: '#38bdf8' }}>x-simulate-error: middleware-corrupt-context</code>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleTriggerCascading('middleware')}
              disabled={cascadingLoading}
              style={{
                width: '100%',
                padding: '0.5rem',
                borderRadius: '6px',
                border: 'none',
                fontWeight: 700,
                fontSize: '0.75rem',
                cursor: 'pointer',
                background: 'linear-gradient(135deg, #d97706 0%, #b45309 100%)',
                color: '#ffffff',
                boxShadow: '0 4px 12px rgba(217, 119, 6, 0.35)',
                transition: 'all 0.2s',
                opacity: cascadingLoading ? 0.6 : 1
              }}
            >
              {cascadingLoading ? 'Executing...' : 'Trigger Silent Middleware Crash ⚡'}
            </button>
          </div>

          {/* Scenario 3 */}
          <div style={{ background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(168, 85, 247, 0.3)', borderRadius: '10px', padding: '0.85rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                <span style={{ fontWeight: 700, fontSize: '0.82rem', color: '#a855f7' }}>3. Primary + Broken Cleanup</span>
                <span style={{ fontSize: '0.68rem', fontWeight: 700, background: 'rgba(168, 85, 247, 0.2)', color: '#e9d5ff', padding: '0.15rem 0.45rem', borderRadius: '4px' }}>2 Distinct Bugs</span>
              </div>
              <div style={{ fontSize: '0.73rem', color: '#cbd5e1', marginBottom: '0.4rem', lineHeight: 1.4 }}>
                Primary service fails (Error #1). Inside its catch block, rollback/cleanup routine (<code style={{ color: '#e9d5ff' }}>user.helper.js:executeCleanupAlert</code>) also fails (Error #2).
              </div>
              <div style={{ fontSize: '0.68rem', color: '#94a3b8', background: 'rgba(255,255,255,0.03)', padding: '0.35rem', borderRadius: '6px', marginBottom: '0.6rem' }}>
                Header: <code style={{ color: '#38bdf8' }}>x-simulate-error: service-fail,cleanup-fail</code>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleTriggerCascading('dual_bug')}
              disabled={cascadingLoading}
              style={{
                width: '100%',
                padding: '0.5rem',
                borderRadius: '6px',
                border: 'none',
                fontWeight: 700,
                fontSize: '0.75rem',
                cursor: 'pointer',
                background: 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)',
                color: '#ffffff',
                boxShadow: '0 4px 12px rgba(124, 58, 237, 0.35)',
                transition: 'all 0.2s',
                opacity: cascadingLoading ? 0.6 : 1
              }}
            >
              {cascadingLoading ? 'Executing...' : 'Trigger Primary + Broken Cleanup ⚡'}
            </button>
          </div>

        </div>

        {/* Custom Combination Row */}
        <div style={{ marginTop: '0.85rem', padding: '0.65rem 0.85rem', borderRadius: '8px', background: 'rgba(0,0,0,0.25)', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: '1', minWidth: '260px' }}>
            <span style={{ fontSize: '0.75rem', color: '#cbd5e1', fontWeight: 600 }}>Custom Fault Steps:</span>
            <input
              type="text"
              value={customFaultInput}
              onChange={(e) => setCustomFaultInput(e.target.value)}
              placeholder="e.g. helper-db,cleanup-fail"
              className="mono"
              style={{
                flex: '1',
                padding: '0.4rem 0.7rem',
                borderRadius: '6px',
                background: 'var(--bg-secondary)',
                color: '#f8fafc',
                border: '1px solid var(--border-color)',
                fontSize: '0.75rem'
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => handleTriggerCascading('custom')}
            disabled={cascadingLoading}
            style={{
              padding: '0.45rem 1rem',
              borderRadius: '6px',
              border: 'none',
              fontWeight: 700,
              fontSize: '0.75rem',
              cursor: 'pointer',
              background: '#0284c7',
              color: '#ffffff',
              transition: 'all 0.2s',
              opacity: cascadingLoading ? 0.6 : 1
            }}
          >
            Trigger Custom Combination 💥
          </button>
        </div>

        {/* Live Simulation Feedback Card */}
        {cascadingResult && (
          <div style={{ marginTop: '0.85rem', padding: '0.85rem', borderRadius: '8px', background: 'rgba(15, 23, 42, 0.9)', border: '1px solid rgba(16, 185, 129, 0.4)', fontSize: '0.78rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.4rem' }}>
              <span style={{ fontWeight: 700, color: '#f8fafc' }}>
                Scenario Executed: <strong style={{ color: '#34d399' }}>{cascadingResult.scenario}</strong>
              </span>
              <span style={{ color: '#f43f5e', fontWeight: 700 }}>
                HTTP Status: {cascadingResult.status} (Server Error) &bull; {cascadingResult.duration}ms
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.6rem', marginTop: '0.5rem' }}>
              <div style={{ background: 'rgba(0,0,0,0.3)', padding: '0.5rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.68rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>Single Correlation ID Sent:</div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.2rem' }}>
                  <span className="mono" style={{ color: '#38bdf8', fontWeight: 600, wordBreak: 'break-all' }}>{cascadingResult.correlationId}</span>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(cascadingResult.correlationId)}
                    style={{ fontSize: '0.68rem', padding: '0.2rem 0.5rem', background: 'rgba(56, 189, 248, 0.15)', border: '1px solid rgba(56, 189, 248, 0.3)', color: '#38bdf8', borderRadius: '4px', cursor: 'pointer', marginLeft: '0.4rem' }}
                  >
                    Copy
                  </button>
                </div>
              </div>

              <div style={{ background: 'rgba(0,0,0,0.3)', padding: '0.5rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: '0.68rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>Expected Error Logs in Kibana:</div>
                <div style={{ color: '#f59e0b', fontWeight: 700, marginTop: '0.2rem' }}>
                  {cascadingResult.expectedErrors} Linked Error Logs under this same ID
                </div>
              </div>
            </div>

            <div style={{ marginTop: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.3rem', background: 'rgba(0,0,0,0.25)', padding: '0.5rem 0.7rem', borderRadius: '6px' }}>
              <div><strong style={{ color: '#f43f5e' }}>True Root Cause:</strong> <span className="mono" style={{ color: '#cbd5e1' }}>{cascadingResult.rootCause}</span></div>
              <div><strong style={{ color: '#a78bfa' }}>Cascading Symptom:</strong> <span className="mono" style={{ color: '#cbd5e1' }}>{cascadingResult.symptom}</span></div>
              <div><strong style={{ color: '#94a3b8' }}>API Response:</strong> <span className="mono" style={{ color: '#fca5a5' }}>{cascadingResult.error}</span></div>
            </div>

            <div style={{ marginTop: '0.6rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span className="mono" style={{ color: '#94a3b8', fontSize: '0.72rem' }}>
                Kibana Filter: <code style={{ color: '#38bdf8' }}>{`request.id : "${cascadingResult.correlationId}"`}</code>
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <a
                  href="http://localhost:5601/app/discover"
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: '#38bdf8', textDecoration: 'underline', fontSize: '0.72rem', fontWeight: 600 }}
                >
                  View in Kibana ↗
                </a>
                <span style={{ color: '#475569' }}>•</span>
                <a
                  href="http://127.0.0.1:3010"
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: '#f43f5e', textDecoration: 'underline', fontSize: '0.72rem', fontWeight: 600 }}
                >
                  Check Incident Tracker (3010) ↗
                </a>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* COMPREHENSIVE SIMULATOR: GET, POST, PUT, DELETE with REAL-LIFE ERRORS */}
      <section className="observability-card" style={{ borderColor: 'rgba(99, 102, 241, 0.4)' }}>
        <div className="obs-header" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontWeight: 600, color: '#f8fafc' }}>
              API Request Simulator (GET, POST, PUT, DELETE)
            </span>
          </div>
          
          {/* Method Selector Tabs: GET, POST, PUT, DELETE */}
          <div style={{ display: 'inline-flex', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
            {['GET', 'POST', 'PUT', 'DELETE'].map((m) => {
              const colors = {
                GET: '#06b6d4',
                POST: '#10b981',
                PUT: '#f59e0b',
                DELETE: '#f43f5e'
              };
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => setSimMethod(m)}
                  style={{
                    padding: '0.4rem 0.85rem',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: 'none',
                    background: simMethod === m ? colors[m] : 'var(--bg-glass)',
                    color: simMethod === m ? '#ffffff' : 'var(--text-muted)',
                    transition: 'all 0.15s'
                  }}
                >
                  {m}
                </button>
              );
            })}
          </div>
        </div>

        {/* Simulator Controls Body */}
        <div style={{ marginTop: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          
          {/* Row 1: Endpoint & Output Decision (Correct vs Error) */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Target Endpoint:{' '}
              <strong className="mono" style={{ color: '#818cf8' }}>
                {simMethod === 'GET' && `/api/simulate/get?targetId=${simTargetId || 'all'}`}
                {simMethod === 'POST' && `/api/simulate/post`}
                {simMethod === 'PUT' && `/api/simulate/put/${simTargetId || '1'}`}
                {simMethod === 'DELETE' && `/api/simulate/delete/${simTargetId || '1'}`}
              </strong>
            </span>

            {/* Decision Toggle */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>Decide Output:</span>
              <div style={{ display: 'inline-flex', borderRadius: '6px', overflow: 'hidden', border: '1px solid var(--border-color)' }}>
                <button
                  type="button"
                  onClick={() => setSimMode('correct')}
                  style={{
                    padding: '0.35rem 0.8rem',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: 'none',
                    background: simMode === 'correct' ? '#10b981' : 'var(--bg-glass)',
                    color: '#ffffff'
                  }}
                >
                  ✓ Correct Log (200/201)
                </button>
                <button
                  type="button"
                  onClick={() => setSimMode('error')}
                  style={{
                    padding: '0.35rem 0.8rem',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: 'none',
                    background: simMode === 'error' ? '#f43f5e' : 'var(--bg-glass)',
                    color: '#ffffff'
                  }}
                >
                  ⚠ Error Log (500/503/504)
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: Target ID Input (For GET, PUT, DELETE) */}
          {(simMethod === 'GET' || simMethod === 'PUT' || simMethod === 'DELETE') && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <label style={{ fontSize: '0.75rem', color: 'var(--text-dim)', width: '130px' }}>
                Target Resource ID:
              </label>
              <input
                type="text"
                placeholder={simMethod === 'GET' ? 'ID or empty for all' : 'e.g. 15'}
                value={simTargetId}
                onChange={(e) => setSimTargetId(e.target.value)}
                className="mono"
                style={{
                  width: '180px',
                  padding: '0.45rem 0.75rem',
                  borderRadius: '6px',
                  background: 'var(--bg-secondary)',
                  color: '#f8fafc',
                  border: '1px solid var(--border-color)',
                  fontSize: '0.8rem'
                }}
              />
            </div>
          )}

          {/* Row 3: Custom JSON Payload (For POST and PUT) */}
          {(simMethod === 'POST' || simMethod === 'PUT') && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'var(--text-dim)', marginBottom: '0.25rem' }}>
                <span>Custom JSON Payload:</span>
                <button
                  type="button"
                  className="btn-text"
                  onClick={() => setSimPayload(JSON.stringify({
                    name: `User ${Math.floor(Math.random() * 900 + 100)}`,
                    email: `dev_${Date.now()}@example.com`,
                    department: simMethod === 'PUT' ? "Updated Operations" : "Engineering",
                    accessLevel: "admin"
                  }, null, 2))}
                  style={{ fontSize: '0.7rem', color: 'var(--primary)' }}
                >
                  Generate Sample Payload
                </button>
              </div>
              <textarea
                rows="3"
                className="mono"
                value={simPayload}
                onChange={(e) => setSimPayload(e.target.value)}
                style={{
                  width: '100%',
                  background: 'var(--bg-secondary)',
                  color: '#e2e8f0',
                  border: '1px solid var(--border-color)',
                  borderRadius: '8px',
                  padding: '0.55rem',
                  fontSize: '0.75rem',
                  lineHeight: '1.4'
                }}
              />
            </div>
          )}

          {/* Row 4: Realistic Error Scenarios Dropdown (If Error Mode) */}
          {simMode === 'error' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'rgba(244, 63, 94, 0.08)', padding: '0.75rem', borderRadius: '8px', border: '1px solid rgba(244, 63, 94, 0.25)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#fca5a5', width: '130px' }}>
                  Select Real-Life Error:
                </label>
                <select
                  value={simScenario}
                  onChange={(e) => {
                    setSimScenario(e.target.value);
                    const opt = REAL_LIFE_ERROR_OPTIONS.find(o => o.id === e.target.value);
                    if (opt) setSimCustomStatus(opt.defaultStatus.toString());
                  }}
                  style={{
                    flex: '1',
                    minWidth: '280px',
                    padding: '0.5rem 0.8rem',
                    borderRadius: '6px',
                    background: 'var(--bg-secondary)',
                    color: '#f8fafc',
                    border: '1px solid rgba(244, 63, 94, 0.4)',
                    fontSize: '0.8rem'
                  }}
                >
                  {REAL_LIFE_ERROR_OPTIONS.map(opt => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </div>

              {/* Custom Error Message Input (If Custom Scenario Selected) */}
              {simScenario === 'custom' && (
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.25rem' }}>
                  <input
                    type="text"
                    placeholder="Type custom error message (e.g. S3 Bucket EACCES: Permission denied)..."
                    value={simCustomError}
                    onChange={(e) => setSimCustomError(e.target.value)}
                    style={{
                      flex: '1',
                      padding: '0.45rem 0.75rem',
                      borderRadius: '6px',
                      background: 'var(--bg-secondary)',
                      color: '#f8fafc',
                      border: '1px solid rgba(244, 63, 94, 0.3)',
                      fontSize: '0.75rem'
                    }}
                  />
                  <input
                    type="number"
                    placeholder="HTTP Status"
                    value={simCustomStatus}
                    onChange={(e) => setSimCustomStatus(e.target.value)}
                    style={{
                      width: '100px',
                      padding: '0.45rem 0.75rem',
                      borderRadius: '6px',
                      background: 'var(--bg-secondary)',
                      color: '#f8fafc',
                      border: '1px solid rgba(244, 63, 94, 0.3)',
                      fontSize: '0.75rem'
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Trigger Button */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
            <button
              type="button"
              onClick={handleExecuteSimulation}
              disabled={simulating}
              style={{
                padding: '0.6rem 1.4rem',
                borderRadius: '8px',
                border: 'none',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
                background: simMode === 'error' ? 'var(--accent-rose)' : 'var(--accent-emerald)',
                color: '#ffffff',
                boxShadow: simMode === 'error' ? '0 0 15px rgba(244, 63, 94, 0.4)' : '0 0 15px rgba(16, 185, 129, 0.4)',
                opacity: simulating ? 0.6 : 1,
                transition: 'all 0.2s'
              }}
            >
              {simulating
                ? `Executing ${simMethod}...`
                : simMode === 'error'
                ? `Send ${simMethod} (Produce Real-Life Error Log) 💥`
                : `Send ${simMethod} (Produce Correct Log) ✓`}
            </button>
          </div>
        </div>

        {/* Live Simulation Feedback Card */}
        {lastSimulationResult && (
          <div style={{ marginTop: '0.85rem', padding: '0.75rem', borderRadius: '8px', background: 'rgba(0,0,0,0.3)', border: '1px solid var(--border-color)', fontSize: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
              <span>
                Status:{' '}
                <strong style={{ color: lastSimulationResult.success ? '#10b981' : '#f43f5e' }}>
                  {lastSimulationResult.status} {lastSimulationResult.success ? 'SUCCESS (CORRECT LOG)' : 'FAILURE (ERROR LOG)'}
                </strong>
              </span>
              <span className="mono" style={{ color: 'var(--text-dim)' }}>{lastSimulationResult.duration}ms</span>
            </div>
            <div className="mono" style={{ color: '#cbd5e1' }}>
              {lastSimulationResult.data?.message || lastSimulationResult.error}
            </div>
            <div style={{ marginTop: '0.4rem', color: 'var(--text-dim)' }}>
              {lastSimulationResult.success 
                ? 'ℹ Logged as INFO in Kibana table. (No incident created)'
                : '⚠ Logged as ERROR with Stack Trace in Kibana table. Incident Tracker (port 3010) captures this via 1-min cron!'}
            </div>
          </div>
        )}
      </section>

      {/* Observability Correlation Banner */}
      <section className="observability-card">
        <div className="obs-header">
          <span>Real-Time Request Correlation Tracking</span>
          {lastAction && <span className="mono" style={{ color: '#cbd5e1' }}>{lastAction}</span>}
        </div>
        <div className="obs-content">
          <div>
            <span className="obs-label">FRONTEND GENERATED CORRELATION ID (Sent in Request Headers):</span>
            <span className="obs-id mono">{lastCorrelationId || 'Ready for first request...'}</span>
          </div>
          {lastCorrelationId && (
            <button
              className="btn-copy"
              onClick={() => copyToClipboard(lastCorrelationId)}
              title="Copy correlationId"
            >
              {copied ? 'Copied!' : 'Copy ID'}
            </button>
          )}
        </div>
        {lastCorrelationId && (
          <div className="obs-info">
            Kibana KQL Query Filter: <span className="mono query">{`request.id : "${lastCorrelationId}"`}</span>
          </div>
        )}
      </section>

      {/* Main Content Area: Controls + Users Table */}
      <main className="main-content">
        <div className="toolbar">
          <div className="search-bar">
            <form onSubmit={async (e) => {
              e.preventDefault();
              if (!searchId.trim()) return;
              setLastAction(`GET /api/users/${searchId}`);
              const res = await userApi.getUserById(searchId.trim());
              setLastCorrelationId(res.correlationId);
              if (res.success) {
                setViewUser(res.data);
                showToast(`Found user with ID ${searchId}`, 'success');
              } else {
                showToast(res.error, 'error');
              }
            }} className="search-form">
              <input
                type="number"
                placeholder="Find User by ID..."
                value={searchId}
                onChange={(e) => setSearchId(e.target.value)}
                min="1"
              />
              <button type="submit" className="btn-secondary">
                Search ID
              </button>
            </form>
            {searchId && (
              <button
                className="btn-text"
                onClick={() => {
                  setSearchId('');
                  loadUsers();
                }}
              >
                Clear
              </button>
            )}
          </div>

          <div className="toolbar-actions">
            <button className="btn-secondary" onClick={loadUsers} disabled={loading}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M23 4v6h-6"></path>
                <path d="M1 20v-6h6"></path>
                <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
              </svg>
              Refresh
            </button>
            <button className="btn-primary" onClick={() => setIsCreateOpen(true)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="12" y1="5" x2="12" y2="19"></line>
                <line x1="5" y1="12" x2="19" y2="12"></line>
              </svg>
              Create User
            </button>
          </div>
        </div>

        {/* Users Table */}
        <div className="table-card">
          <table className="user-table">
            <thead>
              <tr>
                <th style={{ width: '80px' }}>ID</th>
                <th>Full Name</th>
                <th>Email Address</th>
                <th>Created At</th>
                <th>Updated At</th>
                <th style={{ width: '130px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="6" className="table-empty">
                    Fetching users from MySQL via Express API...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan="6" className="table-empty">
                    No users found in database. Click "Create User" to add one!
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr key={user.id}>
                    <td className="mono" style={{ color: 'var(--primary)' }}>
                      #{user.id}
                    </td>
                    <td style={{ fontWeight: 500 }}>{user.name}</td>
                    <td className="mono" style={{ color: 'var(--text-muted)' }}>
                      {user.email}
                    </td>
                    <td className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                      {new Date(user.createdAt).toLocaleString()}
                    </td>
                    <td className="mono" style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                      {new Date(user.updatedAt).toLocaleString()}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="action-buttons">
                        <button
                          className="btn-icon"
                          title="Edit user"
                          onClick={() => {
                            setEditUser(user);
                            setFormData({ name: user.name, email: user.email });
                            setEditMode('correct');
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
                          </svg>
                        </button>
                        <button
                          className="btn-icon delete"
                          title="Delete user"
                          onClick={() => {
                            setDeleteConfirmUser(user);
                            setDeleteMode('correct');
                          }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <polyline points="3 6 5 6 21 6"></polyline>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </main>

      {/* Create User Modal (POST) */}
      {isCreateOpen && (
        <div className="modal-overlay" onClick={() => setIsCreateOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Create New User</h2>
              <button className="modal-close" onClick={() => setIsCreateOpen(false)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleCreateSubmit}>
              <div className="modal-body">
                {/* Decision toggle */}
                <div style={{ marginBottom: '1rem', padding: '0.6rem', borderRadius: '8px', background: 'rgba(0,0,0,0.25)', border: '1px solid var(--border-color)' }}>
                  <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '0.4rem' }}>
                    Decide Output Log Mode:
                  </label>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => setCreateMode('correct')}
                      style={{
                        flex: '1',
                        padding: '0.4rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: 'none',
                        cursor: 'pointer',
                        background: createMode === 'correct' ? '#10b981' : 'var(--bg-glass)',
                        color: '#ffffff'
                      }}
                    >
                      ✓ Correct Log (201 OK)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreateMode('error')}
                      style={{
                        flex: '1',
                        padding: '0.4rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: 'none',
                        cursor: 'pointer',
                        background: createMode === 'error' ? '#f43f5e' : 'var(--bg-glass)',
                        color: '#ffffff'
                      }}
                    >
                      ⚠ Error Log (503 Error)
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="create-name">Full Name</label>
                  <input
                    id="create-name"
                    type="text"
                    required
                    placeholder="e.g. John Doe"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="create-email">Email Address</label>
                  <input
                    id="create-email"
                    type="email"
                    required
                    placeholder="e.g. john@example.com"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setIsCreateOpen(false)}>
                  Cancel
                </button>
                <button 
                  type="submit" 
                  className="btn-primary"
                  style={{ background: createMode === 'error' ? 'var(--accent-rose)' : 'var(--primary)' }}
                >
                  {createMode === 'error' ? 'Create (Produce Error Log) 💥' : 'Create User (Normal) ✓'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal (PUT) with Decision on Correct vs Error */}
      {editUser && (
        <div className="modal-overlay" onClick={() => setEditUser(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">Update User #{editUser.id}</h2>
              <button className="modal-close" onClick={() => setEditUser(null)}>
                &times;
              </button>
            </div>
            <form onSubmit={handleEditSubmit}>
              <div className="modal-body">
                {/* Decision toggle for PUT */}
                <div style={{ marginBottom: '1rem', padding: '0.6rem', borderRadius: '8px', background: 'rgba(0,0,0,0.25)', border: '1px solid var(--border-color)' }}>
                  <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '0.4rem' }}>
                    Decide Output Log Mode for this PUT:
                  </label>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => setEditMode('correct')}
                      style={{
                        flex: '1',
                        padding: '0.4rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: 'none',
                        cursor: 'pointer',
                        background: editMode === 'correct' ? '#10b981' : 'var(--bg-glass)',
                        color: '#ffffff'
                      }}
                    >
                      ✓ Correct Log (200 OK)
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditMode('error')}
                      style={{
                        flex: '1',
                        padding: '0.4rem',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: 'none',
                        cursor: 'pointer',
                        background: editMode === 'error' ? '#f43f5e' : 'var(--bg-glass)',
                        color: '#ffffff'
                      }}
                    >
                      ⚠ Error Log (500 Error)
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="edit-name">Full Name</label>
                  <input
                    id="edit-name"
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="edit-email">Email Address</label>
                  <input
                    id="edit-email"
                    type="email"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setEditUser(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  style={{ background: editMode === 'error' ? 'var(--accent-rose)' : 'var(--primary)' }}
                >
                  {editMode === 'error' ? 'Save (Produce Error Log) 💥' : 'Save Changes (Normal) ✓'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (DELETE) with Decision on Correct vs Error */}
      {deleteConfirmUser && (
        <div className="modal-overlay" onClick={() => setDeleteConfirmUser(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ color: 'var(--accent-rose)' }}>
                Confirm User Deletion
              </h2>
              <button className="modal-close" onClick={() => setDeleteConfirmUser(null)}>
                &times;
              </button>
            </div>
            <div className="modal-body">
              <p>
                Delete user <strong>{deleteConfirmUser.name}</strong> (ID: #{deleteConfirmUser.id})?
              </p>

              {/* Decision toggle inside Delete Modal */}
              <div style={{ marginTop: '0.8rem', padding: '0.6rem', borderRadius: '8px', background: 'rgba(0,0,0,0.25)', border: '1px solid var(--border-color)' }}>
                <label style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block', marginBottom: '0.4rem' }}>
                  Decide Output Log Mode for this DELETE:
                </label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    onClick={() => setDeleteMode('correct')}
                    style={{
                      flex: '1',
                      padding: '0.4rem',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      background: deleteMode === 'correct' ? '#10b981' : 'var(--bg-glass)',
                      color: '#ffffff'
                    }}
                  >
                    ✓ Correct Log (200 OK)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteMode('error')}
                    style={{
                      flex: '1',
                      padding: '0.4rem',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      borderRadius: '6px',
                      border: 'none',
                      cursor: 'pointer',
                      background: deleteMode === 'error' ? '#f43f5e' : 'var(--bg-glass)',
                      color: '#ffffff'
                    }}
                  >
                    ⚠ Error Log (500 Error)
                  </button>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setDeleteConfirmUser(null)}>
                Cancel
              </button>
              <button
                className="btn-primary"
                style={{ background: deleteMode === 'error' ? 'var(--accent-rose)' : 'var(--accent-emerald)' }}
                onClick={handleDeleteConfirm}
              >
                {deleteMode === 'error' ? 'Confirm (Produce Error Log) 💥' : 'Confirm Delete User ✓'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View User by ID Modal */}
      {viewUser && (
        <div className="modal-overlay" onClick={() => setViewUser(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">User Details #{viewUser.id}</h2>
              <button className="modal-close" onClick={() => setViewUser(null)}>
                &times;
              </button>
            </div>
            <div className="modal-body">
              <pre className="json-viewer mono">{JSON.stringify(viewUser, null, 2)}</pre>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setViewUser(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="toast-container">
          <div className={`toast ${toast.type}`}>
            {toast.type === 'success' ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                <polyline points="22 4 12 14.01 9 11.01"></polyline>
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" strokeWidth="2">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="12" y1="8" x2="12" y2="12"></line>
                <line x1="12" y1="16" x2="12.01" y2="16"></line>
              </svg>
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
