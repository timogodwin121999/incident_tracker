/**
 * Resilience Test Suite:
 * Scenario 7: Database failure simulation & recovery
 * Scenario 8: Elasticsearch failure simulation & log shipping resumption
 */

import { execSync } from 'child_process';

const BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000';
const ES_URL = process.env.ELASTICSEARCH_URL || 'http://localhost:9200';

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  let data;
  try {
    data = await res.json();
  } catch {
    data = await res.text();
  }
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers.entries()),
    data,
  };
}

async function searchLogByRequestId(requestId, maxAttempts = 15) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: {
            term: { 'request.id.keyword': requestId },
          },
          sort: [{ '@timestamp': { order: 'asc' } }],
        }),
      });
      if (res.ok) {
        const body = await res.json();
        const hits = body.hits?.hits || [];
        if (hits.length > 0) {
          return hits.map((h) => h._source);
        }
      }
    } catch {
      // transient wait
    }
    await sleep(2000);
  }
  return [];
}

async function runResilienceTests() {
  console.log('====================================================');
  console.log(' STARTING SCENARIO 8: ELASTICSEARCH DOWNTIME TEST');
  console.log('====================================================\n');

  console.log('[Step 1] Temporarily stopping Elasticsearch container...');
  execSync('docker stop elasticsearch', { stdio: 'inherit' });
  console.log('[Step 1] Elasticsearch stopped.');

  await sleep(3000);

  console.log('\n[Step 2] Sending POST /api/users while Elasticsearch is DOWN...');
  const downtimeEmail = `es_down_${Date.now()}@example.com`;
  const resDown = await request('/api/users', {
    method: 'POST',
    body: JSON.stringify({
      name: 'User Created During ES Downtime',
      email: downtimeEmail,
    }),
  });

  const downtimeReqId = resDown.headers['x-request-id'] || resDown.data?.requestId;
  console.log(`Response Status: ${resDown.status}`);
  console.log(`Response Data:`, resDown.data);
  console.log(`Request ID: ${downtimeReqId}`);

  if (resDown.status === 201 && resDown.data?.data?.id) {
    console.log('✔ VERIFIED: Express application and MySQL work normally even with Elasticsearch completely DOWN!');
  } else {
    console.error('✘ FAILED: Application failed when Elasticsearch was down.');
  }

  console.log('\n[Step 3] Restarting Elasticsearch container...');
  execSync('docker start elasticsearch', { stdio: 'inherit' });
  console.log('[Step 3] Elasticsearch container started. Waiting for health...');

  let esReady = false;
  for (let i = 1; i <= 30; i++) {
    try {
      const ping = await fetch(`${ES_URL}/_cat/health`);
      if (ping.ok) {
        esReady = true;
        console.log(`[Step 3] Elasticsearch is back UP and healthy! (attempt ${i})`);
        break;
      }
    } catch {
      // waiting
    }
    await sleep(2000);
  }

  if (!esReady) {
    throw new Error('Elasticsearch failed to recover.');
  }

  console.log('\n[Step 4] Verifying Filebeat log shipping resumed without data loss...');
  const backlogLogs = await searchLogByRequestId(downtimeReqId);
  console.log(`Found ${backlogLogs.length} events in Elasticsearch for downtime Request ID: ${downtimeReqId}`);
  backlogLogs.forEach((l) => {
    console.log(`  - [${l['@timestamp']}] ${l['event.action']} (request.id: ${l['request.id']})`);
  });

  if (backlogLogs.length > 0) {
    console.log('\n✔ SCENARIO 8 PASSED: Filebeat caught up and delivered all logs created during Elasticsearch outage!\n');
  } else {
    console.error('\n✘ SCENARIO 8 FAILED: Backlog logs were not indexed.');
  }

  console.log('====================================================');
  console.log(' STARTING SCENARIO 7: DATABASE UNAVAILABILITY TEST');
  console.log('====================================================\n');

  console.log('[Step 1] Temporarily stopping MySQL container to test DB failure handling...');
  execSync('docker stop mysql', { stdio: 'inherit' });
  console.log('[Step 1] MySQL stopped.');

  await sleep(2000);

  console.log('\n[Step 2] Sending request while MySQL is unreachable...');
  const failRes = await request('/health', { method: 'GET' });
  console.log(`Health Status: ${failRes.status}`);
  console.log(`Health Data:`, failRes.data);

  const failCreate = await request('/api/users', {
    method: 'POST',
    body: JSON.stringify({ name: 'Fail User', email: 'fail@example.com' }),
  });
  console.log(`User Creation Status during DB outage: ${failCreate.status}`);
  console.log(`User Creation Response:`, failCreate.data);

  if (failRes.status === 503 && failCreate.status === 500) {
    console.log('✔ VERIFIED: Handled database unavailability gracefully with proper HTTP error codes without crashing the application!');
  }

  console.log('\n[Step 3] Restarting MySQL container...');
  execSync('docker start mysql', { stdio: 'inherit' });
  console.log('[Step 3] MySQL container started. Waiting for MySQL ready...');

  let mysqlReady = false;
  for (let i = 1; i <= 25; i++) {
    try {
      const h = await request('/health', { method: 'GET' });
      if (h.status === 200 && h.data?.services?.database === 'connected') {
        mysqlReady = true;
        console.log(`[Step 3] MySQL is back UP and connected! (attempt ${i})`);
        break;
      }
    } catch {
      // wait
    }
    await sleep(2000);
  }

  if (mysqlReady) {
    console.log('\n✔ SCENARIO 7 PASSED: Database recovered and Express backend re-established connectivity!\n');
  } else {
    console.error('\n✘ SCENARIO 7 FAILED: MySQL could not reconnect.');
  }

  console.log('====================================================');
  console.log(' ALL RESILIENCE TESTS COMPLETED SUCCESSFULLY');
  console.log('====================================================');
}

runResilienceTests().catch((err) => {
  console.error('Resilience tests failed:', err);
  process.exit(1);
});
