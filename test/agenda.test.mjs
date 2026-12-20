import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { route } from '../src/router.mjs';
import { groupReady } from '../src/group.mjs';
import { renderInput } from '../src/model-input.mjs';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const store=join(root,'examples','store');
test('resumption is opt-in, runs before new requests, and cannot leak its instructions', async()=>{
  const plain=await route('[studio] 도구',{store});
  assert.deepEqual(plain.ready.map(e=>e.payload.project),['studio']);
  const r=await route('[studio] 도구',{store,resume:true});
  assert.deepEqual(r.ready.map(e=>e.payload.project),['garden','studio']);
  assert.equal(r.ready[0].payload.continuation_id,'seedling-check');
  assert.ok(!JSON.stringify(r.ready[1]).includes('seedlings'));
  assert.equal(groupReady(r)[0].payload.continuation_id,'seedling-check');
});
test('agenda honors priority, timing and working/blocked/completed state',async t=>{
  const tmp=await mkdtemp(join(root,'only-one-test-'));
  const names=['projects.json','garden.json','agenda.json'];
  t.after(async()=>{ for(const n of names) await unlink(join(tmp,n)); await rmdir(tmp); });
  const put=(name,v)=>writeFile(join(tmp,name),JSON.stringify(v));
  await put(names[0],[{id:'garden',aliases:[]}]);
  await put(names[1],{project:'garden',snapshot:{text:'Fiction',source:'sample'},records:[],next_steps:{a:'Check bed A',b:'Check bed B'}});
  const entry=(id,priority,state,due_at,step)=>({id,priority,state,due_at,step,project:'garden'});
  await put(names[2],[
    entry('late',5,'ready','2031-01-01T00:00:00Z','a'),
    entry('busy',5,'working',null,'a'),
    entry('blocked',5,'blocked',null,'a'),
    entry('complete',5,'completed',null,'a'),
    entry('lower',1,'ready',null,'a'),
    entry('ready',4,'ready','2030-01-01T00:00:00Z','b')
  ]);
  const now=Date.parse('2030-01-02T00:00:00Z');
  const r=await route('',{store:tmp,resume:true,now,maxResume:2});
  assert.deepEqual(r.ready.map(e=>e.payload.continuation_id),['ready','lower']);
  assert.deepEqual(r.ready.map(e=>e.payload.task),['Check bed B','Check bed A']);
  await put(names[2],[entry('bad',7,'ready',null,'b')]);
  const bad=await route('[garden] update',{store:tmp,resume:true,now});
  assert.equal(bad.ready.length,1);
  assert.deepEqual(bad.warnings,['agenda_unavailable']);
});
test('batch deduplicates shared records without mixing projects',async()=>{
  const r=await route('[garden] 물주기\n[library] 분류\n[garden] 물주기 지침',{store});
  const out=groupReady(r);
  assert.deepEqual(out.map(e=>e.indices),[[0,2],[1]]);
  assert.equal(out[0].payload.context.records.length,1);
  assert.deepEqual(out[0].payload.tasks.map(t=>t.uses),[[0],[0]]);
  assert.ok(!JSON.stringify(out[0]).includes('example:library'));
  assert.ok(out[0].input_bytes < r.ready[0].input_bytes+r.ready[2].input_bytes);
  assert.equal(groupReady(r,{limit:r.ready[0].input_bytes}).length,3);
});

test('compact model input preserves task-to-record references and omits transport metadata',async()=>{
  const plan=await route('[garden] 물주기\n[garden] 파종\n[library] 분류',{store});
  const [garden]=groupReady(plan);
  const rendered=renderInput(garden.payload);
  assert.match(rendered,/0 \[R0\] "물주기"/);
  assert.match(rendered,/1 \[R1\] "파종"/);
  assert.ok(!rendered.includes('example:'));
  assert.ok(!rendered.includes('lends illustrated'));
  assert.equal(garden.payload.context.records[0].source,'example:garden/v2');
});
