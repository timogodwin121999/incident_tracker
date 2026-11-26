export const ES_URL = process.env.ELASTICSEARCH_URL || 'http://elasticsearch:9200';
export const KIBANA_URL = process.env.KIBANA_URL || 'http://kibana:5601';

/**
 * Emits a structured genesis/onboarding log into Elasticsearch so that
 * Kibana Discover, Data Views, and Dashboards immediately recognize the new service.name.
 */
export async function emitApplicationGenesisLog(app) {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '.');
  const indexName = `user-management-logs-${today}`;
  const doc = {
    '@timestamp': new Date().toISOString(),
    'log.level': 'info',
    'service.name': app.app_name,
    'event.action': 'application.onboarded',
    'request.id': `onboard-${app.app_name}-${Date.now()}`,
    message: `[Incident Tracker] Application "${app.display_name || app.app_name}" (${app.app_name}) onboarded & registered with cron "${app.cron_interval}".`,
    application: {
      app_name: app.app_name,
      display_name: app.display_name || app.app_name,
      github_repo: app.github_repo,
      github_branch: app.github_branch || 'main',
      cron_interval: app.cron_interval,
      status: app.status || 'ACTIVE'
    }
  };

  try {
    const res = await fetch(`${ES_URL}/${indexName}/_doc?refresh=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc)
    });

    if (!res.ok) {
      const errText = await res.text();
      console.warn(`[KibanaService] Failed to emit genesis log to ES (${res.status}): ${errText}`);
      return { ok: false, status: res.status };
    }

    const result = await res.json();
    console.log(`[KibanaService] Emitted genesis log for "${app.app_name}" into ${indexName} (id: ${result._id})`);
    return { ok: true, id: result._id, index: indexName };
  } catch (err) {
    console.warn(`[KibanaService] ES genesis log error:`, err.message);
    return { ok: false, error: err.message };
  }
}

/**
 * Ensures the Kibana Data View exists and refreshes its field list,
 * and ensures an Application Observability Dashboard exists in Kibana.
 */
export async function syncKibanaDashboard(app = null) {
  const results = { genesisLog: null, kibanaRefreshed: false };

  if (app) {
    results.genesisLog = await emitApplicationGenesisLog(app);
  }

  try {
    // Ensure Data View exists and is named "Audit Logs"
    await fetch(`${KIBANA_URL}/api/data_views/data_view`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'kbn-xsrf': 'true'
      },
      body: JSON.stringify({
        data_view: {
          id: 'user-management-logs-view',
          title: 'user-management-logs-*',
          name: 'Audit Logs',
          timeFieldName: '@timestamp'
        },
        override: true
      })
    }).catch(() => {});

    // Create/Update a saved search & dashboard in Kibana for Application Logs
    const savedSearchPayload = {
      attributes: {
        title: 'All Applications Error & Activity Logs',
        description: 'Live stream of logs across all onboarded applications filtered by service.name',
        columns: ['service.name', 'log.level', 'request.id', 'http.request.method', 'url.path', 'message'],
        sort: [['@timestamp', 'desc']],
        kibanaSavedObjectMeta: {
          searchSourceJSON: JSON.stringify({
            query: { query: '', language: 'kuery' },
            filter: [],
            indexRefName: 'kibanaSavedObjectMeta.searchSourceJSON.index'
          })
        }
      },
      references: [
        {
          id: 'user-management-logs-view',
          name: 'kibanaSavedObjectMeta.searchSourceJSON.index',
          type: 'index-pattern'
        }
      ]
    };

    await fetch(`${KIBANA_URL}/api/saved_objects/search/all-applications-logs-search?overwrite=true`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'kbn-xsrf': 'true'
      },
      body: JSON.stringify(savedSearchPayload)
    }).catch(() => {});

    const dashboardPayload = {
      attributes: {
        title: 'Incident Tracker - Application Observability Dashboard',
        description: 'Auto-updated dashboard for all onboarded applications (Network Operations, Payment Network, etc.)',
        hits: 0,
        timeRestore: false,
        panelsJSON: JSON.stringify([
          {
            version: '8.15.3',
            type: 'search',
            gridData: { x: 0, y: 0, w: 48, h: 20, i: '1' },
            panelIndex: '1',
            embeddableConfig: { enhancements: {} },
            panelRefName: 'panel_1'
          }
        ]),
        optionsJSON: JSON.stringify({ useMargins: true, syncColors: false, hidePanelTitles: false }),
        kibanaSavedObjectMeta: {
          searchSourceJSON: JSON.stringify({ query: { query: '', language: 'kuery' }, filter: [] })
        }
      },
      references: [
        {
          name: 'panel_1',
          type: 'search',
          id: 'all-applications-logs-search'
        }
      ]
    };

    const dashRes = await fetch(`${KIBANA_URL}/api/saved_objects/dashboard/application-observability-dashboard?overwrite=true`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'kbn-xsrf': 'true'
      },
      body: JSON.stringify(dashboardPayload)
    });

    if (dashRes.ok) {
      results.kibanaRefreshed = true;
      console.log('[KibanaService] Kibana Application Observability Dashboard synced.');
    }
  } catch (err) {
    console.warn('[KibanaService] Kibana dashboard sync warning:', err.message);
  }

  return results;
}
