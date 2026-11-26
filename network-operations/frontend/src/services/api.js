/**
 * API Client for User Management with Client-Side Correlation ID Tracking
 */

const BASE_URL = '/api/users';

let currentAppName = 'network-operations';

export function setActiveAppName(appName) {
  currentAppName = appName || 'network-operations';
}

export function getActiveAppName() {
  return currentAppName;
}

export function generateCorrelationId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function apiRequest(endpoint = '', options = {}) {
  const correlationId = options.headers?.['x-correlation-id'] || generateCorrelationId();
  const url = endpoint.startsWith('/api') ? endpoint : `${BASE_URL}${endpoint}`;

  const headers = {
    'Content-Type': 'application/json',
    'x-correlation-id': correlationId,
    'x-request-id': correlationId,
    'x-app-name': currentAppName,
    ...(options.headers || {}),
  };

  const startTime = Date.now();
  let responseData;
  let status = 0;

  try {
    const res = await fetch(url, { ...options, headers });
    status = res.status;
    const text = await res.text();
    try {
      responseData = text ? JSON.parse(text) : {};
    } catch {
      responseData = { raw: text };
    }

    if (!res.ok) {
      const errorMessage = responseData.error || responseData.message || `Request failed with status ${status}`;
      return {
        success: false,
        error: errorMessage,
        data: responseData,
        correlationId,
        status,
        duration: Date.now() - startTime,
      };
    }

    return {
      success: true,
      data: responseData.data || responseData,
      correlationId,
      status,
      duration: Date.now() - startTime,
    };
  } catch (err) {
    return {
      success: false,
      error: err.message,
      correlationId,
      status: status || 500,
      duration: Date.now() - startTime,
    };
  }
}

export const userApi = {
  // Create user (POST /api/users)
  createUser(userData, mode = 'correct') {
    return apiRequest(`?mode=${mode}`, {
      method: 'POST',
      body: JSON.stringify(userData),
    });
  },

  // Get all users (GET /api/users)
  getAllUsers(mode = 'correct') {
    return apiRequest(`?mode=${mode}`, {
      method: 'GET',
    });
  },

  // Get user by ID (GET /api/users/:id)
  getUserById(id, mode = 'correct') {
    return apiRequest(`/${id}?mode=${mode}`, {
      method: 'GET',
    });
  },

  // Update user (PUT /api/users/:id)
  updateUser(id, updateData, mode = 'correct') {
    return apiRequest(`/${id}?mode=${mode}`, {
      method: 'PUT',
      body: JSON.stringify(updateData),
    });
  },

  // Delete user (DELETE /api/users/:id)
  deleteUser(id, mode = 'correct') {
    return apiRequest(`/${id}?mode=${mode}`, {
      method: 'DELETE',
    });
  },

  // GET Simulator: GET /api/simulate/get
  simulateCustomGet({ targetId = '', mode = 'error', scenario = 'mysql_connection_refused', errorMessage = '', statusCode = 500 } = {}) {
    const params = new URLSearchParams({
      mode,
      scenario,
      ...(targetId ? { targetId } : {}),
      ...(errorMessage ? { message: errorMessage } : {}),
      ...(statusCode ? { statusCode: statusCode.toString() } : {})
    });
    return apiRequest(`/api/simulate/get?${params.toString()}`, {
      method: 'GET'
    });
  },

  // POST Simulator: POST /api/simulate/post
  simulateCustomPost({ payload, mode = 'error', scenario = 'mysql_connection_refused', errorMessage, statusCode = 500 }) {
    return apiRequest('/api/simulate/post', {
      method: 'POST',
      body: JSON.stringify({ payload, mode, scenario, errorMessage, statusCode }),
    });
  },

  // PUT Simulator: PUT /api/simulate/put/:id
  simulateCustomPut(id, { payload, mode = 'error', scenario = 'db_deadlock_timeout', errorMessage, statusCode = 500 }) {
    return apiRequest(`/api/simulate/put/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify({ payload, mode, scenario, errorMessage, statusCode }),
    });
  },

  // DELETE Simulator: DELETE /api/simulate/delete/:id
  simulateCustomDelete(id, { mode = 'error', scenario = 'db_deadlock_timeout', errorMessage, statusCode = 500 } = {}) {
    const params = new URLSearchParams({
      mode,
      scenario,
      ...(errorMessage ? { errorMessage } : {}),
      ...(statusCode ? { statusCode: statusCode.toString() } : {})
    });
    return apiRequest(`/api/simulate/delete/${encodeURIComponent(id)}?${params.toString()}`, {
      method: 'DELETE',
    });
  },

  // Multi-Function Fault Injection & Cascading Error Simulator
  simulateCascadingFault(scenarioKey, customHeader = '') {
    const faultMapping = {
      cascade: 'helper-db',
      middleware: 'middleware-corrupt-context',
      dual_bug: 'service-fail,cleanup-fail',
      custom: customHeader
    };
    const headerValue = faultMapping[scenarioKey] || customHeader || 'helper-db';
    const correlationId = generateCorrelationId();

    return apiRequest('/api/users', {
      method: 'POST',
      headers: {
        'x-correlation-id': correlationId,
        'x-request-id': correlationId,
        'x-simulate-error': headerValue,
      },
      body: JSON.stringify({
        name: `Cascading Simulator (${scenarioKey})`,
        email: `sim_${scenarioKey}_${Date.now()}@cascade.test`,
      }),
    });
  },
};

export default userApi;
