/**
 * Multi-Function Fault Injection & Cascading Error Simulator
 *
 * Triggers realistic multi-function failure scenarios under a single correlationId
 * to verify Kibana log aggregation and the Gemini root-cause incident analyzer.
 */

import crypto from 'crypto';

const API_BASE_URL = process.env.API_BASE_URL || 'http://127.0.0.1:3015';
const ES_URL = process.env.ELASTICSEARCH_URL || 'http://127.0.0.1:9200';

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function sendRequest(endpoint, options = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

    let body;
    const text = await res.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }

    return {
      status: res.status,
      headers: Object.fromEntries(res.headers.entries()),
      body,
    };
  } catch (err) {
    return {
      status: 0,
      headers: {},
      error: err.message,
    };
  }
}

async function fetchLogsFromElasticsearch(correlationId, maxAttempts = 10) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    await sleep(1500);
    try {
      const res = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: {
            bool: {
              should: [
                { match_phrase: { 'request.id': correlationId } },
                { match_phrase: { message: correlationId } },
              ],
            },
          },
          sort: [{ '@timestamp': { order: 'asc' } }],
          size: 50,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const hits = data.hits?.hits || [];
        if (hits.length > 0) {
          return hits.map((h) => h._source);
        }
      }
    } catch {
      // transient connection retry
    }
  }
  return [];
}

async function runSimulation() {
  console.log('========================================================================');
  console.log(' ⚡ MULTI-FUNCTION FAULT INJECTION & CASCADING ERROR SIMULATOR');
  console.log(' Target API Base URL:', API_BASE_URL);
  console.log(' Elasticsearch URL:  ', ES_URL);
  console.log('========================================================================\n');

  const now = Date.now();
  const summaryReport = [];

  // =========================================================================
  // SCENARIO 1: Catch-and-Rethrow Cascade (2 Error Logs, 1 Root Cause)
  // Deepest layer (Helper) fails -> Upper layer (Service) catches & logs symptom
  // =========================================================================
  const cid1 = crypto.randomUUID();
  console.log(`[SCENARIO 1] Catch-and-Rethrow Cascade`);
  console.log(`  Correlation ID:       ${cid1}`);
  console.log(`  Fault Trigger Header: x-simulate-error: helper-db`);
  console.log(`  Expected Flow:        Controller -> Service -> Helper(throws ERROR #1) -> Service(logs ERROR #2)`);
  console.log(`  Root Cause Location:  src/helpers/user.helper.js (insertUserRecord)`);
  console.log(`  Symptom Location:     src/services/user.service.js (createUser)`);

  const res1 = await sendRequest('/api/users', {
    method: 'POST',
    headers: {
      'x-correlation-id': cid1,
      'x-simulate-error': 'helper-db',
    },
    body: JSON.stringify({
      name: 'Cascading Failure Test',
      email: `cascade_${now}@company.com`,
    }),
  });

  console.log(`  HTTP Response Status: ${res1.status}`);
  console.log(`  Response Error:       ${res1.body?.error || JSON.stringify(res1.body)}`);

  summaryReport.push({
    scenario: '1. Catch-and-Rethrow Cascade',
    correlationId: cid1,
    status: res1.status,
    rootCauseFile: 'kibana-logging-demo/backend/src/helpers/user.helper.js',
    rootCauseFn: 'userHelper.insertUserRecord',
    cascadingFile: 'kibana-logging-demo/backend/src/services/user.service.js',
    cascadingFn: 'userService.createUser',
    expectedErrors: 2,
  });

  console.log('\n------------------------------------------------------------------------\n');

  // =========================================================================
  // SCENARIO 2: Silent Middleware Mutation -> Downstream Crash
  // Middleware mutates/strips context silently -> Service fails downstream
  // =========================================================================
  const cid2 = crypto.randomUUID();
  console.log(`[SCENARIO 2] Silent Middleware Mutation -> Downstream Crash`);
  console.log(`  Correlation ID:       ${cid2}`);
  console.log(`  Fault Trigger Header: x-simulate-error: middleware-corrupt-context`);
  console.log(`  Expected Flow:        contextMiddleware(strips context silently) -> Controller -> Service(crashes with TypeError)`);
  console.log(`  Root Cause Location:  src/middleware/contextMiddleware.js (silent context corruption)`);
  console.log(`  Crash Location:       src/services/user.service.js (createUser)`);

  const res2 = await sendRequest('/api/users', {
    method: 'POST',
    headers: {
      'x-correlation-id': cid2,
      'x-simulate-error': 'middleware-corrupt-context',
    },
    body: JSON.stringify({
      name: 'Corrupt Context Test',
      email: `mw_corrupt_${now}@company.com`,
    }),
  });

  console.log(`  HTTP Response Status: ${res2.status}`);
  console.log(`  Response Error:       ${res2.body?.error || JSON.stringify(res2.body)}`);

  summaryReport.push({
    scenario: '2. Silent Middleware Mutation',
    correlationId: cid2,
    status: res2.status,
    rootCauseFile: 'kibana-logging-demo/backend/src/middleware/contextMiddleware.js',
    rootCauseFn: 'contextMiddleware',
    cascadingFile: 'kibana-logging-demo/backend/src/services/user.service.js',
    cascadingFn: 'userService.createUser',
    expectedErrors: 1,
  });

  console.log('\n------------------------------------------------------------------------\n');

  // =========================================================================
  // SCENARIO 3: Primary Failure + Broken Cleanup/Catch Handler (2 Distinct Bugs)
  // Service fails (ERROR #1) -> inside catch, cleanup alert helper also fails (ERROR #2)
  // =========================================================================
  const cid3 = crypto.randomUUID();
  console.log(`[SCENARIO 3] Primary Failure + Broken Cleanup Handler (2 Distinct Bugs)`);
  console.log(`  Correlation ID:       ${cid3}`);
  console.log(`  Fault Trigger Header: x-simulate-error: service-fail,cleanup-fail`);
  console.log(`  Expected Flow:        Service(fails ERROR #1) -> catch block -> Helper.executeCleanupAlert(fails ERROR #2)`);
  console.log(`  Bug #1 Location:      src/services/user.service.js (userService.createUser)`);
  console.log(`  Bug #2 Location:      src/helpers/user.helper.js (userHelper.executeCleanupAlert)`);

  const res3 = await sendRequest('/api/users', {
    method: 'POST',
    headers: {
      'x-correlation-id': cid3,
      'x-simulate-error': 'service-fail,cleanup-fail',
    },
    body: JSON.stringify({
      name: 'Dual Bug Test',
      email: `dual_bug_${now}@company.com`,
    }),
  });

  console.log(`  HTTP Response Status: ${res3.status}`);
  console.log(`  Response Error:       ${res3.body?.error || JSON.stringify(res3.body)}`);

  summaryReport.push({
    scenario: '3. Primary Failure + Broken Cleanup',
    correlationId: cid3,
    status: res3.status,
    rootCauseFile: 'kibana-logging-demo/backend/src/services/user.service.js & src/helpers/user.helper.js',
    rootCauseFn: 'userService.createUser & userHelper.executeCleanupAlert',
    cascadingFile: 'Both fail independently inside primary & error handling paths',
    cascadingFn: 'Dual-fault under single request',
    expectedErrors: 2,
  });

  console.log('\n========================================================================');
  console.log(' 📊 SIMULATION SUMMARY & INCIDENT TRACKER VERIFICATION TARGETS');
  console.log('========================================================================');
  summaryReport.forEach((item) => {
    console.log(`\n• Scenario: ${item.scenario}`);
    console.log(`  Correlation ID:   ${item.correlationId}`);
    console.log(`  HTTP Response:    ${item.status}`);
    console.log(`  Expected Errors:  ${item.expectedErrors} in Kibana`);
    console.log(`  True Root Cause:  ${item.rootCauseFile} -> ${item.rootCauseFn}`);
    console.log(`  Cascade / Crash:  ${item.cascadingFile} -> ${item.cascadingFn}`);
  });

  // Verify log ingestion into Elasticsearch
  console.log('\n------------------------------------------------------------------------');
  console.log(' 🔍 Verifying Filebeat -> Elasticsearch Log Ingestion for Simulated Correlation IDs...');
  console.log('------------------------------------------------------------------------');
  await sleep(3000);

  for (const item of summaryReport) {
    const logs = await fetchLogsFromElasticsearch(item.correlationId, 10);
    const errorLogs = logs.filter((l) => (l['log.level'] || '').toLowerCase() === 'error');
    console.log(`[ES Check] Correlation ID: ${item.correlationId}`);
    console.log(`  Total Log Entries: ${logs.length} | Error Logs: ${errorLogs.length} (Expected: ${item.expectedErrors})`);
    errorLogs.forEach((errLog, idx) => {
      console.log(`    Error #${idx + 1}: ${errLog.message}`);
    });
  }

  console.log('\n========================================================================');
  console.log(' ✔ Cascading simulation finished. Incident cron will group errors by correlationId!');
  console.log('========================================================================\n');
}

runSimulation().catch((err) => {
  console.error('Fatal error during simulation execution:', err);
  process.exit(1);
});
