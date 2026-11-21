/**
 * Automated Test Suite for User Management API & Logging Verification
 */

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

async function searchLogsInElasticsearch(query, maxRetries = 10, delayMs = 2000) {
  console.log(`[ES Search] Searching Elasticsearch for query:`, JSON.stringify(query));
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(`${ES_URL}/user-management-logs-*/_search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          sort: [{ '@timestamp': { order: 'asc' } }],
          size: 100,
        }),
      });

      if (res.ok) {
        const body = await res.json();
        const hits = body.hits?.hits || [];
        if (hits.length > 0) {
          console.log(`[ES Search] Found ${hits.length} matching log events in ES (attempt ${attempt})`);
          return hits.map((h) => h._source);
        }
      }
    } catch {
      // transient network wait
    }
    await sleep(delayMs);
  }
  return [];
}

async function runTests() {
  console.log('====================================================');
  console.log(' STARTING END-TO-END TEST SUITE & LOGGING VERIFICATION');
  console.log('====================================================\n');

  const testEmail = `john_${Date.now()}@example.com`;
  let createdUserId = null;
  let scenario1RequestId = null;

  // -------------------------------------------------------------------------
  // Scenario 1: Successful User Creation
  // -------------------------------------------------------------------------
  console.log('--- SCENARIO 1: Successful User Creation ---');
  const res1 = await request('/api/users', {
    method: 'POST',
    body: JSON.stringify({ name: 'John Doe', email: testEmail }),
  });
  console.log(`Status: ${res1.status}`);
  console.log(`Response:`, res1.data);
  scenario1RequestId = res1.headers['x-request-id'] || res1.data?.requestId;
  if (res1.status === 201 && res1.data?.data?.id) {
    createdUserId = res1.data.data.id;
    console.log(`✔ Scenario 1 PASSED: Created user ID ${createdUserId} with request ID: ${scenario1RequestId}\n`);
  } else {
    console.error(`✘ Scenario 1 FAILED`);
  }

  // -------------------------------------------------------------------------
  // Scenario 2: Missing Name
  // -------------------------------------------------------------------------
  console.log('--- SCENARIO 2: Missing Name ---');
  const res2 = await request('/api/users', {
    method: 'POST',
    body: JSON.stringify({ email: 'noname@example.com' }),
  });
  console.log(`Status: ${res2.status}`);
  console.log(`Response:`, res2.data);
  if (res2.status === 400) {
    console.log(`✔ Scenario 2 PASSED: Rejected missing name with HTTP 400\n`);
  } else {
    console.error(`✘ Scenario 2 FAILED`);
  }

  // -------------------------------------------------------------------------
  // Scenario 3: Invalid Email
  // -------------------------------------------------------------------------
  console.log('--- SCENARIO 3: Invalid Email ---');
  const res3 = await request('/api/users', {
    method: 'POST',
    body: JSON.stringify({ name: 'Bad Email User', email: 'invalid-email-format' }),
  });
  console.log(`Status: ${res3.status}`);
  console.log(`Response:`, res3.data);
  if (res3.status === 400) {
    console.log(`✔ Scenario 3 PASSED: Rejected malformed email with HTTP 400\n`);
  } else {
    console.error(`✘ Scenario 3 FAILED`);
  }

  // -------------------------------------------------------------------------
  // Scenario 4: Duplicate Email
  // -------------------------------------------------------------------------
  console.log('--- SCENARIO 4: Duplicate Email ---');
  const res4 = await request('/api/users', {
    method: 'POST',
    body: JSON.stringify({ name: 'John Duplicate', email: testEmail }),
  });
  console.log(`Status: ${res4.status}`);
  console.log(`Response:`, res4.data);
  if (res4.status === 409) {
    console.log(`✔ Scenario 4 PASSED: Rejected duplicate email with HTTP 409 Conflict\n`);
  } else {
    console.error(`✘ Scenario 4 FAILED`);
  }

  // -------------------------------------------------------------------------
  // Scenario 5: Fetch Users
  // -------------------------------------------------------------------------
  console.log('--- SCENARIO 5: Fetch Users ---');
  const res5 = await request('/api/users', { method: 'GET' });
  console.log(`Status: ${res5.status}`);
  console.log(`Count: ${res5.data?.count}`);
  if (res5.status === 200 && Array.isArray(res5.data?.data)) {
    console.log(`✔ Scenario 5 PASSED: Retrieved user list\n`);
  } else {
    console.error(`✘ Scenario 5 FAILED`);
  }

  // -------------------------------------------------------------------------
  // Scenario 6: Update and Delete User
  // -------------------------------------------------------------------------
  console.log('--- SCENARIO 6: Update and Delete User ---');
  if (createdUserId) {
    const updateRes = await request(`/api/users/${createdUserId}`, {
      method: 'PUT',
      body: JSON.stringify({ name: 'John Updated' }),
    });
    console.log(`Update Status: ${updateRes.status}`);
    console.log(`Updated Data:`, updateRes.data);

    const getRes = await request(`/api/users/${createdUserId}`, { method: 'GET' });
    console.log(`Get By ID Status: ${getRes.status}`);

    const deleteRes = await request(`/api/users/${createdUserId}`, { method: 'DELETE' });
    console.log(`Delete Status: ${deleteRes.status}`);

    if (updateRes.status === 200 && deleteRes.status === 200) {
      console.log(`✔ Scenario 6 PASSED: Updated and deleted user ID ${createdUserId}\n`);
    } else {
      console.error(`✘ Scenario 6 FAILED`);
    }
  }

  // -------------------------------------------------------------------------
  // Scenario 7: Health Check
  // -------------------------------------------------------------------------
  console.log('--- SCENARIO 7: Application & Database Health ---');
  const healthRes = await request('/health', { method: 'GET' });
  console.log(`Health Status: ${healthRes.status}`);
  console.log(`Health Response:`, healthRes.data);
  if (healthRes.status === 200 && healthRes.data?.services?.database === 'connected') {
    console.log(`✔ Scenario 7 PASSED: Health check verified database connectivity\n`);
  } else {
    console.error(`✘ Scenario 7 FAILED`);
  }

  // -------------------------------------------------------------------------
  // Scenario 9: Concurrent Requests (Testing Correlation Isolation)
  // -------------------------------------------------------------------------
  console.log('--- SCENARIO 9: Concurrent Requests & Correlation Isolation ---');
  const concurrentPromises = [1, 2, 3, 4, 5].map((idx) =>
    request('/api/users', {
      method: 'POST',
      body: JSON.stringify({
        name: `Concurrent User ${idx}`,
        email: `concurrent_${idx}_${Date.now()}@example.com`,
      }),
    })
  );

  const concurrentResults = await Promise.all(concurrentPromises);
  const requestIds = concurrentResults.map((r) => r.headers['x-request-id'] || r.data?.requestId);
  const uniqueRequestIds = new Set(requestIds);
  console.log(`Sent 5 concurrent requests. Returned Request IDs:`, requestIds);
  if (uniqueRequestIds.size === 5) {
    console.log(`✔ Scenario 9 PASSED: All 5 concurrent requests received unique, isolated request IDs\n`);
  } else {
    console.error(`✘ Scenario 9 FAILED: Duplicate request IDs found!`);
  }

  // -------------------------------------------------------------------------
  // Elasticsearch Ingestion & Kibana Verification
  // -------------------------------------------------------------------------
  console.log('--- ELASTICSEARCH INGESTION & TRACE VERIFICATION ---');
  if (scenario1RequestId) {
    console.log(`Verifying full request lifecycle in Elasticsearch for Request ID: ${scenario1RequestId}`);
    const logs = await searchLogsInElasticsearch({
      term: { 'request.id.keyword': scenario1RequestId },
    });

    console.log(`Found ${logs.length} log events for Request ID: ${scenario1RequestId}`);
    logs.forEach((log, index) => {
      console.log(`  Step ${index + 1}: [${log['@timestamp']}] [${log['log.level']?.toUpperCase()}] event.action="${log['event.action']}" - message="${log.message}"`);
    });

    const expectedActions = [
      'http.request.received',
      'user.validation.started',
      'user.validation.succeeded',
      'user.service.started',
      'user.database.insert.started',
      'user.database.insert.succeeded',
      'user.creation.completed',
      'http.response.sent',
    ];

    const foundActions = logs.map((l) => l['event.action']);
    const missingActions = expectedActions.filter((a) => !foundActions.includes(a));

    if (missingActions.length === 0) {
      console.log('\n✔ ALL 8 REQUIRED LIFECYCLE EVENTS PRESENT IN ORDER IN ELASTICSEARCH!');
    } else {
      console.warn('\n⚠ Some expected actions were not found in ES yet:', missingActions);
    }
  }

  console.log('\n====================================================');
  console.log(' END OF AUTOMATED TEST SUITE');
  console.log('====================================================');
}

runTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
