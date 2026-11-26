/**
 * Log and payload sanitizer: Strips authorization headers, passwords, tokens, secrets, and PII.
 */

const SENSITIVE_KEYS = new Set([
  'password',
  'pass',
  'pwd',
  'secret',
  'token',
  'accesstoken',
  'access_token',
  'refreshtoken',
  'refresh_token',
  'authorization',
  'auth',
  'apikey',
  'api_key',
  'cookie',
  'set-cookie',
  'creditcard',
  'credit_card',
  'cardnumber',
  'cvv',
  'ssn'
]);

/**
 * Recursively sanitize objects and arrays
 */
export function sanitizeObject(obj, depth = 0) {
  if (depth > 6 || obj === null || obj === undefined) return obj;
  if (typeof obj !== 'object') {
    if (typeof obj === 'string') return sanitizeString(obj);
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeObject(item, depth + 1));
  }

  const cleaned = {};
  for (const [key, val] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (SENSITIVE_KEYS.has(lowerKey)) {
      cleaned[key] = '[REDACTED]';
    } else if (typeof val === 'object') {
      cleaned[key] = sanitizeObject(val, depth + 1);
    } else if (typeof val === 'string') {
      cleaned[key] = sanitizeString(val);
    } else {
      cleaned[key] = val;
    }
  }
  return cleaned;
}

/**
 * Sanitize plain string logs using pattern matching
 */
export function sanitizeString(str) {
  if (!str || typeof str !== 'string') return str;

  return str
    // Bearer / Basic tokens
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9_\-\.]+/gi, '$1 [REDACTED]')
    // JSON style "password": "..." or "token": "..."
    .replace(/(["']?(?:password|pass|token|secret|api_?key|authorization)["']?\s*[:=]\s*["'])([^"']+)(["'])/gi, '$1[REDACTED]$3')
    // Email addresses in payloads (keep domain hint or mask username)
    .replace(/\b([A-Za-z0-9._%+-]{1,3})[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Z|a-z]{2,})\b/g, '$1***@$2')
    // Credit card numbers (13 to 19 digits)
    .replace(/\b(?:\d{4}[ -]?){3}\d{1,4}\b/g, '[REDACTED_CARD]');
}

/**
 * Format log events into chronological timeline string
 */
export function formatChronologicalTimeline(hits) {
  if (!hits || hits.length === 0) {
    return 'No events found in timeline.';
  }

  return hits.map((hit, idx) => {
    const src = sanitizeObject(hit._source || {});
    const timestamp = src['@timestamp'] || new Date().toISOString();
    const time = timestamp.includes('T') ? timestamp.split('T')[1].replace('Z', '') : timestamp;
    const level = (src['log.level'] || src.level || 'INFO').toUpperCase();
    const message = src.message || '';
    const service = src['service.name'] || '';
    const errorDetails = src.error?.message ? ` (Error: ${src.error.message})` : '';

    return `[${idx + 1}] [${time}] [${level}]${service ? ` [${service}]` : ''} ${message}${errorDetails}`;
  }).join('\n');
}
