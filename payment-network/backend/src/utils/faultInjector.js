/**
 * Synthetic Fault Injection Utility
 *
 * SAFETY GUARDRAIL:
 * Completely inert and returns immediately if NODE_ENV === 'production'.
 * Non-invasive: Does not alter execution when 'x-simulate-error' header is absent.
 */

export function isProduction() {
  return process.env.NODE_ENV === 'production';
}

/**
 * Checks whether a specific fault step is requested in the simulation header
 * without throwing an error (useful for silent middleware mutations).
 *
 * @param {object} context - Express req, context object, or headers
 * @param {string} stepName - Name of the step to check (e.g. 'middleware-corrupt-context')
 * @returns {boolean}
 */
export function isFaultActive(context, stepName) {
  if (isProduction() || !context || !stepName) {
    return false;
  }

  const headers =
    context.headers ||
    context.req?.headers ||
    (typeof context.get === 'function'
      ? { 'x-simulate-error': context.get('x-simulate-error') }
      : context);

  const rawHeader =
    headers?.['x-simulate-error'] ||
    headers?.['X-Simulate-Error'] ||
    (typeof context.get === 'function' ? context.get('x-simulate-error') : null);

  if (!rawHeader || typeof rawHeader !== 'string') {
    return false;
  }

  const activeFaults = rawHeader
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const target = stepName.trim().toLowerCase();
  return activeFaults.includes(target) || activeFaults.includes('all');
}

/**
 * Evaluates whether a synthetic fault should be injected at the current step.
 * Throws a descriptive error with err.code = 'SIMULATED_FAULT' and err.step = stepName.
 *
 * @param {object} context - Express req, context object, or headers
 * @param {string} stepName - Name of the current step (e.g. 'helper-db', 'service-fail')
 */
export function maybeInjectFault(context, stepName) {
  if (isProduction() || !context || !stepName) {
    return;
  }

  try {
    if (isFaultActive(context, stepName)) {
      const correlationId =
        context?.correlationId ||
        context?.req?.correlationId ||
        context?.headers?.['x-correlation-id'] ||
        context?.headers?.['x-request-id'] ||
        'N/A';

      const error = new Error(`[SIMULATED_FAULT] Synthetic fault injected at step '${stepName}'`);
      error.code = 'SIMULATED_FAULT';
      error.step = stepName;
      error.correlationId = correlationId;
      error.isSimulated = true;
      throw error;
    }
  } catch (err) {
    if (err.isSimulated) {
      throw err;
    }
    // Fail safe against malformed context headers during cleanup
  }
}

export default {
  isProduction,
  isFaultActive,
  maybeInjectFault,
};
