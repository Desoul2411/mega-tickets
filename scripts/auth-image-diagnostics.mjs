const phases = new Set(['setup', 'image identity', 'context and layers', 'migrations', 'authentication', 'database outage', 'jobs and delivery']);

export function failureMessage(phase) {
  return `FAIL: ${phases.has(phase) ? phase : 'setup'}`;
}
