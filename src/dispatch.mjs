// The host supplies one task handler. This module opens no network connections.
export async function dispatch(plan, execute, { concurrency = 2 } = {}) {
  if (typeof execute !== 'function') throw new TypeError('Provide a task handler');
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8)
    throw new RangeError('Concurrency must be an integer from 1 to 8');
  if (plan?.protocol !== 'project-context/v1' || !Array.isArray(plan.ready))
    throw new TypeError('Provide an Only One routing plan');

  const queues = new Map();
  const indices = new Set();
  for (const entry of plan.ready) {
    if (!Number.isSafeInteger(entry?.index) || entry.index < 0 || indices.has(entry.index) ||
        entry.payload?.protocol !== plan.protocol || typeof entry.payload.project !== 'string' ||
        typeof entry.payload.task !== 'string') throw new TypeError('Invalid ready task');
    indices.add(entry.index);
    const name = entry.payload.project;
    if (!queues.has(name)) queues.set(name, []);
    queues.get(name).push(entry);
  }
  const groups = [...queues.values()].map(q => q.sort((a,b) => a.index - b.index));
  const results = [];
  let cursor = 0;
  async function worker() {
    while (cursor < groups.length) {
      const group = groups[cursor++];
      for (const { index, payload } of group) {
        const project = payload.project;
        try {
          const value = await execute(payload);
          results.push({ index, project, status: 'fulfilled', value });
        } catch {
          // Do not copy error strings, which may contain credentials or model input.
          results.push({ index, project, status: 'rejected', reason: 'task_failed' });
        }
      }
    }
  }
  await Promise.all(Array.from({length: Math.min(concurrency, groups.length)}, worker));
  return results.sort((a,b) => a.index - b.index);
}
