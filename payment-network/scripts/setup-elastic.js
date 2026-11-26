/**
 * Setup script for Elasticsearch Index Template and Kibana Data View
 */

const ES_URL = process.env.ELASTICSEARCH_URL;
const KIBANA_URL = process.env.KIBANA_URL;

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForService(name, url, checkFn, maxAttempts = 40, delayMs = 3000) {
  console.log(`[setup] Waiting for ${name} at ${url}...`);
  for (let i = 1; i <= maxAttempts; i++) {
    try {
      const res = await fetch(url);
      if (checkFn ? checkFn(res) : res.ok) {
        console.log(`[setup] ${name} is ready! (attempt ${i})`);
        return true;
      }
    } catch {
      // ignore connection error during startup
    }
    await sleep(delayMs);
  }
  throw new Error(`Timeout waiting for ${name} at ${url}`);
}

async function setupIndexTemplate() {
  console.log('[setup] Creating Elasticsearch index template for user-management-logs-*...');
  const templatePayload = {
    index_patterns: ['user-management-logs-*'],
    template: {
      settings: {
        number_of_shards: 1,
        number_of_replicas: 0,
      },
      mappings: {
        properties: {
          '@timestamp': { type: 'date' },
          'log.level': { type: 'keyword' },
          'service.name': { type: 'keyword' },
          application: {
            properties: {
              app_name: {
                type: 'text',
                fields: {
                  keyword: { type: 'keyword', ignore_above: 256 },
                },
              },
            },
          },
          'event.action': { type: 'keyword' },
          'request.id': { type: 'keyword' },
          'http.request.method': { type: 'keyword' },
          'url.path': { type: 'keyword' },
          'http.response.status_code': { type: 'integer' },
          duration_ms: { type: 'float' },
          message: {
            type: 'text',
            fields: {
              keyword: { type: 'keyword', ignore_above: 256 },
            },
          },
          userId: { type: 'integer' },
          email: { type: 'keyword' },
          reason: { type: 'text' },
          'error.message': { type: 'text' },
          'error.stack': { type: 'text' },
        },
      },
    },
  };

  const res = await fetch(`${ES_URL}/_index_template/user-management-logs-template`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(templatePayload),
  });

  const body = await res.json();
  if (res.ok) {
    console.log('[setup] Index template created or updated successfully:', body);
  } else {
    console.warn('[setup] Failed to create index template:', body);
  }
}

async function setupKibanaDataView() {
  console.log('[setup] Creating Kibana Data View: user-management-logs-*...');
  const dataViewPayload = {
    data_view: {
      id: 'user-management-logs-view',
      title: 'user-management-logs-*',
      name: 'User Management Logs',
      timeFieldName: '@timestamp',
    },
  };

  const res = await fetch(`${KIBANA_URL}/api/data_views/data_view`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'kbn-xsrf': 'true',
    },
    body: JSON.stringify(dataViewPayload),
  });

  const body = await res.json();
  if (res.ok) {
    console.log('[setup] Kibana Data View created successfully:', body.data_view?.name || body);
  } else if (res.status === 409 || (res.status === 400 && body.message?.includes('Duplicate'))) {
    console.log('[setup] Kibana Data View already exists.');
  } else {
    console.warn('[setup] Kibana Data View response:', res.status, body);
  }

  // Set as default view in Kibana
  try {
    await fetch(`${KIBANA_URL}/api/kibana/settings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'kbn-xsrf': 'true',
      },
      body: JSON.stringify({ changes: { defaultIndex: 'user-management-logs-view' } }),
    });
    console.log('[setup] Set User Management Logs as default view in Kibana.');
  } catch (err) {
    // ignore if already set
  }
}

async function main() {
  try {
    await waitForService('Elasticsearch', `${ES_URL}/_cluster/health`, (res) => res.status === 200);
    await setupIndexTemplate();

    await waitForService('Kibana', `${KIBANA_URL}/api/status`, (res) => res.status === 200 || res.status === 302);
    await setupKibanaDataView();

    console.log('[setup] All Elasticsearch and Kibana setup completed successfully!');
  } catch (error) {
    console.error('[setup] Error during setup:', error);
    process.exit(1);
  }
}

main();
