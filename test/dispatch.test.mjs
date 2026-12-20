import test from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../src/router.mjs';
import { dispatch } from '../src/dispatch.mjs';
import { fileURLToPath } from 'node:url';

const store = fileURLToPath(new URL('../examples/store',import.meta.url));

test('one handler, bounded concurrency, same project serialized, results in request order', async () => {
  const plan = await route('[garden] 물주기\n[library] 분류\n[garden] 파종\n[studio] 도구',{store});
  const held = Promise.withResolvers ? Promise.withResolvers() : (() => {
    let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve };
  })();
  const active = new Set();
  let max = 0;
  let observedOverlap = false;
  const result = await dispatch(plan, async payload => {
    assert.ok(!active.has(payload.project));
    active.add(payload.project);
    max = Math.max(max,active.size);
    if (payload.task === '물주기') await held.promise;
    if (payload.project === 'library') {
      observedOverlap = active.has('garden');
      held.resolve();
    }
    active.delete(payload.project);
    return Object.keys(payload).sort();
  },{concurrency:2});
  assert.equal(max,2);
  assert.equal(observedOverlap,true);
  assert.deepEqual(result.map(r=>r.index),[0,1,2,3]);
  for (const r of result) assert.deepEqual(r.value,['context','project','protocol','task']);
});
test('handler failure stays isolated and no error content is copied', async () => {
  const plan = await route('[garden] 물주기\n[studio] 도구\n누락',{store});
  const results = await dispatch(plan, async p => {
    if (p.project === 'garden') throw new Error('PRIVATE_SENTINEL');
    return 'ok';
  });
  assert.deepEqual(results.map(r=>r.status),['rejected','fulfilled']);
  assert.ok(!JSON.stringify(results).includes('PRIVATE_SENTINEL'));
  await assert.rejects(dispatch(plan,async()=>0,{concurrency:0}),RangeError);
});
