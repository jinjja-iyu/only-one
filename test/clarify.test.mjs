import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { planAdaptive } from '../src/adaptive.mjs';
import { finalizeResults } from '../src/clarify.mjs';
const store=fileURLToPath(new URL('../examples/store',import.meta.url));
test('questions in order for unclear project, task, or earlier reference; valid task still runs',async()=>{
 const text='garden과 library 확인\n[garden] 그거 해줘\n[studio] 지난번에 정한 도구 기준 알려줘\n[studio] 지난번 문서 기준 알려줘\n[library] 분류';
 const p=await planAdaptive(text,{store,language:'ko'});
 assert.deepEqual(p.questions.map(q=>[q.index,q.reason]),[[0,'ambiguous_project'],[1,'task_intent_unclear'],[3,'record_reference_unclear']]);
 assert.deepEqual(p.packets.flatMap(x=>x.indices),[2,4]);
 assert.deepEqual(p.questions[0].options,['garden','library']);
 assert.match(p.questions[1].question,/정확히/);
});
test('vague manual quick stays held without touching a store',async()=>{
 const p=await planAdaptive('[quick] 그거 해줘');
 assert.equal(p.packets.length,0);
 assert.equal(p.questions[0].reason,'task_intent_unclear');
});
test('output clarification is surfaced and missing outcome cannot be presented as an answer',async()=>{
 const p=await planAdaptive('[garden] 물주기\n[library] 분류\n[studio] 도구\n무엇',{store});
 const r=finalizeResults(p,[
  {index:0,status:'needs_clarification',question:'Which bed?'},
  {index:1,status:'answered',text:'Sort by subject.'}
 ]);
 assert.deepEqual(r.answered.map(x=>x.index),[1]);
 assert.deepEqual(r.questions.map(x=>[x.index,x.question]),[[0,'Which bed?'],[3,'Which project should I use for this request?']]);
 assert.deepEqual(r.blocked,[{index:2,reason:'missing_or_invalid_outcome'}]);
 assert.throws(()=>finalizeResults(p,[{index:57,status:'answered',text:'unrelated'}]),TypeError);
});

test('an older version request does not silently get the latest decision',async()=>{
 const p=await planAdaptive('[studio] 도구 이전 버전 알려줘',{store});
 assert.equal(p.packets.length,0);
 assert.equal(p.questions[0].reason,'record_reference_unclear');
});
