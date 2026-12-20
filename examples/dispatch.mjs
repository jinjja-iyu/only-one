import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { route } from '../src/router.mjs';
import { dispatch } from '../src/dispatch.mjs';

const store = fileURLToPath(new URL('./store/', import.meta.url));
const request = await readFile(new URL('./request.txt', import.meta.url), 'utf8');
const plan = await route(request, { store });
// This mock does not call an AI. Replace it in your host, not in the shared example.
const results = await dispatch(plan, async payload => ({
  task: payload.task,
  recordSources: payload.context.records.map(record => record.source)
}));
console.log(JSON.stringify({ results, unresolved: plan.unresolved }, null, 2));
