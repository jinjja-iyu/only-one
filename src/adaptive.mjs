import { route } from './router.mjs';
import { groupReady } from './group.mjs';
import { renderInput } from './model-input.mjs';
import { questionsFor } from './clarify.mjs';

const countBytes = text => Buffer.byteLength(text,'utf8');

// Only compares alternatives with the same required project records.
// Cross-project visibility is off unless the host explicitly allows each project.
export async function planAdaptive(request, {
  measure = countBytes, requestOverhead = 0, language = 'en',
  commonInstructions = '', shareProjects = [], sharedInputLimit = 2400, ...options
} = {}) {
  if (typeof measure !== 'function' || !Number.isFinite(requestOverhead) || requestOverhead<0)
    throw new TypeError('Invalid input cost estimator');
  if (typeof commonInstructions !== 'string' || !Array.isArray(shareProjects) ||
      shareProjects.some(p => typeof p !== 'string' || !p.trim()) ||
      !Number.isSafeInteger(sharedInputLimit) || sharedInputLimit < 1)
    throw new TypeError('Invalid shared input options');
  const plan = await route(request,{...options,adaptive:true});
  function estimate(text){
    const n=measure(commonInstructions ? commonInstructions + '\n' + text : text);
    if (!Number.isFinite(n) || n<0) throw new TypeError('Invalid measured input cost');
    return n + requestOverhead;
  }
  const packets=plan.direct.map(({index,task})=>({
    indices:[index], mode:'direct', model_input:task, estimated_cost:estimate(task)
  }));
  const entries = new Map(plan.ready.map(e=>[e.index,e]));
  const single = e => {
    const model_input=renderInput(e.payload);
    return { indices:[e.index],mode:'scoped',project:e.payload.project,model_input,
      estimated_cost:estimate(model_input),...(e.payload.continuation_id ?
      { continuation_id:e.payload.continuation_id } : {}) };
  };
  for(const e of groupReady(plan,{limit:options.limit})){
    if(e.payload.protocol!=='project-context-batch/v1'){
      packets.push(single(e));
      continue;
    }
    const singles=e.indices.map(i=>single(entries.get(i)));
    const model_input=renderInput(e.payload);
    const combined=estimate(model_input);
    if(combined<singles.reduce((sum,r)=>sum+r.estimated_cost,0)){
      packets.push({indices:e.indices,mode:'scoped_batch',project:e.payload.project,
        model_input,estimated_cost:combined});
    } else packets.push(...singles);
  }
  // Keep continuations out of shared calls and preserve the agenda's priority.
  // Sharing is only for independent, read-only requests with one existing packet per project.
  const allowed = new Set(shareProjects);
  if (measure !== countBytes && allowed.size > 1 && !options.resume && !packets.some(p => p.continuation_id)) {
    const counts = new Map();
    for (const p of packets) if (p.project) counts.set(p.project, (counts.get(p.project) ?? 0) + 1);
    const eligible = packets.filter(p => allowed.has(p.project) && counts.get(p.project) === 1);
    const replaced = new Set();
    const shared = [];
    for (let i=0;i<eligible.length;) {
      let best;
      let bestSaving=0;
      // Try bounded contiguous candidates; a packet that is too large cannot drag others in.
      for (let end=i+2;end<=Math.min(i+8,eligible.length);end++) {
        const group=eligible.slice(i,end);
        const indices=group.flatMap(p=>p.indices).sort((a,b)=>a-b);
        const model_input=[
          'Answer by index. Use only its section and listed records.',
          ...group.map(p=>'Task indexes '+p.indices.join(',')+'\n'+p.model_input)
        ].join('\n\n');
        if (countBytes(model_input)>sharedInputLimit) break;
        const estimated_cost=estimate(model_input);
        const saving=group.reduce((n,p)=>n+p.estimated_cost,0)-estimated_cost;
        if (saving>bestSaving) {
          bestSaving=saving;
          best={group,packet:{mode:'shared_batch',projects:group.map(p=>p.project),
            indices,model_input,estimated_cost}};
        }
      }
      if (!best) { i++; continue; }
      best.group.forEach(p=>replaced.add(p));
      shared.push(best.packet);
      i+=best.group.length;
    }
    const unchanged=packets.filter(p=>!replaced.has(p));
    packets.splice(0,packets.length,...unchanged,...shared);
  }
  return {...plan,questions:questionsFor(plan.unresolved,language),
    ...(commonInstructions ? {common_instructions:commonInstructions} : {}),
    packets:packets.sort((a,b)=>a.indices[0]-b.indices[0]),cost_unit:measure===countBytes?'utf8_bytes':'host_units'};
}
