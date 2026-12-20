import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { route } from '../src/router.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const store = join(root, 'examples', 'store');
const cli = join(root, 'bin', 'router.mjs');
const request = '[garden] 물주기 규칙\n[library] 분류 형식\n[studio] 도구 기준';
test('mixed requests get three separate payloads with matching records', async () => {
  const r = await route(request,{store});
  assert.deepEqual(r.ready.map(x => x.payload.project), ['garden','library','studio']);
  assert.deepEqual(r.ready.map(x => x.payload.context.records.map(y => y.key)), [['watering'],['catalog'],['tools']]);
  assert.ok(!JSON.stringify(r.ready[0]).includes('example:library'));
  assert.ok(!JSON.stringify(r.ready[0]).includes('example:studio'));
});
test('newer version shadows old version', async () => {
  const r = await route('[garden] 물주기',{store});
  assert.equal(r.ready[0].payload.context.records[0].version, 2);
  assert.ok(!JSON.stringify(r).includes('at noon'));
});
test('unknown, mixed and untagged follow-up are held, no context loaded', async () => {
  const r = await route('garden과 분류 보고\n계속해줘\n[wrong] 상태',{store});
  assert.equal(r.ready.length, 0);
  assert.deepEqual(r.unresolved.map(x => x.reason), ['ambiguous_project','missing_project','unknown_project']);
});
test('Korean alias routes; embedded ASCII suffix is not an alias', async () => {
  const r = await route('정원 물주기\nstandardgarden 물주기',{store});
  assert.equal(r.ready[0].payload.project,'garden');
  assert.equal(r.unresolved[0].reason,'missing_project');
});
test('unselected note files do not even need to exist; pending supersedes prior', async t => {
  const sandbox = await mkdtemp(join(root, 'test-store-'));
  t.after(async () => {
    for (const name of ['projects.json', 'garden.json', 'studio.json']) {
      try { await unlink(join(sandbox, name)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    await rmdir(sandbox);
  });
  const write = (name,data) => writeFile(join(sandbox,name), JSON.stringify(data));
  await write('projects.json',[{id:'garden',aliases:[]},{id:'studio',aliases:[]}]);
  await write('garden.json',{project:'garden',snapshot:{text:'example',source:'s'},records:[
    {key:'a',version:1,status:'confirmed',terms:['placement'],text:'old',source:'s1'},
    {key:'a',version:2,status:'pending',terms:['placement'],text:'new',source:'s2'}
  ]});
  const r = await route('[garden] placement',{store:sandbox});
  assert.deepEqual(r.ready[0].payload.context.records,[]);
  const mixed = await route('[studio] backup\n[garden] placement',{store:sandbox,compare:true});
  assert.equal(mixed.ready[0].payload.project,'garden');
  assert.equal(mixed.unresolved[0].reason,'project_notes_unavailable');
  assert.ok(mixed.comparison.unavailable);
  await writeFile(join(sandbox,'studio.json'),'{broken');
  const broken = await route('[garden] placement\n[studio] backup',{store:sandbox});
  assert.equal(broken.ready.length,1);
  assert.equal(broken.unresolved[0].reason,'project_notes_unavailable');
});
test('budget omits optional record and rejects oversized base payload', async () => {
  const r = await route('[garden] 물주기',{store,limit:260});
  assert.equal(r.ready[0].omitted_for_budget,1);
  assert.ok(r.ready[0].input_bytes <= 260);
  assert.equal((await route('[garden] 물주기',{store,limit:10})).unresolved[0].reason,'required_context_exceeds_budget');
});
test('CLI file, comparison and machine-readable output', () => {
  const p = spawnSync(process.execPath,[cli,'--store',store,'--file',join(root,'examples/request.txt'),'--compare'],{encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  const r = JSON.parse(p.stdout);
  assert.equal(r.ready.length,3);
  assert.ok(r.comparison.scoped_bytes < r.comparison.baseline_bytes);
});
test('CLI stdin preserves ready results when a second task is unresolved', () => {
  const p = spawnSync(process.execPath,[cli,'--store',store],{input:'[garden] 물주기\n계속해',encoding:'utf8'});
  assert.equal(p.status,2,p.stderr);
  assert.equal(JSON.parse(p.stdout).ready.length,1);
});

test('inline known tags split before any project payload is built', async () => {
  const r = await route('[garden] 물주기 [library] 분류 [studio] 도구',{store});
  assert.deepEqual(r.ready.map(i => i.payload.task),['물주기','분류','도구']);
});
test('ordinary bracketed words are preserved and rejected when input is too large', async () => {
  const r = await route('[garden] 물주기 [메모]',{store});
  assert.equal(r.ready[0].payload.task,'물주기 [메모]');
  await assert.rejects(route('x'.repeat(65537),{store}), /64 KiB/);
  await assert.rejects(route('[garden] x\n'.repeat(101),{store}), /100 tasks/);
});

test('CLI rejects oversized stdin before routing', () => {
  const p = spawnSync(process.execPath,[cli,'--store',store],{input:'x'.repeat(65537),encoding:'utf8'});
  assert.equal(p.status,1,p.stderr);
  assert.match(p.stderr,/64 KiB/);
  assert.equal(p.stdout,'');
});
