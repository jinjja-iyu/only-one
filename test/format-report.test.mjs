import test from 'node:test';
import assert from 'node:assert/strict';
import {formatReport} from '../src/format-report.mjs';

test('prioritizes completed work, then questions, then optional notes with blank lines', ()=>{
 const out=formatReport({answered:[{index:2,label:'분류표',text:'분류표를 정리했어.'},{index:0,label:'요약',text:'요약을 만들었어.'}],
 questions:[{index:1,label:'문서 버전',question:'어느 버전을 말하는 거야?'}],blocked:[]},
 {language:'ko',notes:['원본은 유지했어.']});
 assert.equal(out,'처리 완료\n - 요약: 요약을 만들었어.\n - 분류표: 분류표를 정리했어.\n\n답변 필요\n - 문서 버전 질문: 어느 버전을 말하는 거야?\n\n참고\n - 원본은 유지했어.');
});
test('omits empty sections and keeps operational blocks out of completed',()=>{
 const out=formatReport({answered:[],questions:[],blocked:[{index:0,reason:'project_notes_unavailable'}]},{language:'ko'});
 assert.equal(out,'완료하지 못한 일\n - 작업 1: 프로젝트 기록을 열 수 없었어');
});


test('an existing host formatter wins without default sections', async () => {
 const result={answered:[{index:0,text:'Sorted the library catalog.'}],questions:[],blocked:[]};
 const notes=['An optional note.'];
 const original='  {"status":"ok"}\n';
 const reply=await formatReport(result,{language:'ko',notes,replyRenderer:async (received,options)=>{
  assert.equal(received,result);
  assert.deepEqual(options,{language:'ko',notes});
  return original;
 }});
 assert.equal(reply,original);
});

test('empty host replies and formatter errors are not replaced with the default', () => {
 const result={answered:[{index:0,text:'Sorted the library catalog.'}],questions:[],blocked:[]};
 assert.equal(formatReport(result,{replyRenderer:()=>''}),'');
 assert.throws(()=>formatReport(result,{replyRenderer:'markdown'}),TypeError);
 assert.throws(()=>formatReport(result,{replyRenderer:()=>{throw Error('Host error');}}),/Host error/);
});

test('combines finalized mock outcomes with labels for router clarification', async () => {
 const {finalizeResults}=await import('../src/clarify.mjs');
 const outcomes=[
  {index:2,status:'answered',label:'Parcel',text:'In transit.\nExpected tomorrow.'},
  {index:1,status:'answered',label:'Parts',text:'The parts list is ready.'}
 ];
 const result=finalizeResults({packets:[{indices:[1,2]}],unresolved:[{index:0,reason:'ambiguous_project'}]},outcomes,{taskLabels:{0:'Catalog',1:'Parts estimate'}});
 assert.equal(formatReport(result),'Completed\n - Parts estimate: The parts list is ready.\n - Parcel: In transit. Expected tomorrow.\n\nReply needed\n - Catalog question: This could refer to more than one project. Which one should I use, or how should I split it?');
});

test('lets the caller choose words without changing the default layout',()=>{
 const result={answered:[{index:0,text:'Ready.'}],questions:[{index:1,label:'Catalog',question:'Which edition?'}],blocked:[]};
 assert.equal(formatReport(result,{terms:{done:'Finished',questions:'Your input',task:'Item',question:'check'}}),
  'Finished\n - Item 1: Ready.\n\nYour input\n - Catalog check: Which edition?');
 assert.equal(formatReport(result,{terms:{done:'Finished'},replyRenderer:()=>'<custom/>'}),'<custom/>');
 assert.equal(formatReport({answered:[],questions:[],blocked:[]}), '');
});

test('interim report puts confirmed active work between finished work and questions',async()=>{
 const {finalizeResults}=await import('../src/clarify.mjs');
 const plan={packets:[{indices:[1,2]}],unresolved:[{index:0,reason:'ambiguous_project'}]};
 const taskLabels={0:'카탈로그',1:'부품 견적',2:'택배 조회'};
 const completed=[{index:1,status:'answered',text:'견적을 정리했어.'}];
 const opts={language:'ko',taskLabels};
 const interim=finalizeResults(plan,completed,{...opts,activeTasks:[{index:2,text:'배송 상태를 조회하고 있어.'}]});
 assert.equal(formatReport(interim,{language:'ko'}),'처리 완료\n - 부품 견적: 견적을 정리했어.\n\n처리 중\n - 택배 조회: 배송 상태를 조회하고 있어.\n\n답변 필요\n - 카탈로그 질문: 여러 프로젝트가 걸려 있어. 어느 쪽인지, 아니면 어떻게 나누면 되는지 알려줘.');
 assert.equal(finalizeResults(plan,completed,opts).blocked[0].index,2);
 assert.throws(()=>finalizeResults(plan,completed,{...opts,activeTasks:[{index:1}]}),TypeError);
 assert.throws(()=>finalizeResults(plan,completed,{...opts,activeTasks:[{index:0}]}),TypeError);
 const done=finalizeResults(plan,[...completed,{index:2,status:'answered',text:'배송 중이야.'}],opts);
 assert.doesNotMatch(formatReport(done,{language:'ko'}),/처리 중/);
});