import { bytes } from './router.mjs';

// A batch never crosses a project boundary. Continuations stay separate.
export function groupReady(plan, { limit = 1600 } = {}) {
  if (plan?.protocol !== 'project-context/v1' || !Array.isArray(plan.ready) ||
      !Number.isSafeInteger(limit) || limit < 1) throw new TypeError('Invalid grouping input');
  const projects = new Map();
  const output = [];
  for (const e of plan.ready) {
    const p = e.payload;
    if (p.continuation_id) { output.push(e); continue; }
    if (!projects.has(p.project)) projects.set(p.project, []);
    projects.get(p.project).push(e);
  }
  const single = e => ({ ...e, indices:[e.index] });
  function make(group) {
    const p = group[0].payload;
    const records = new Map();
    const tasks = group.map(({index,payload})=>{
      const uses = payload.context.records.map(record => {
        // Records are keyed by project, key, and version; no foreign scope in a group.
        const key=JSON.stringify([record.key,record.version]);
        if (!records.has(key)) records.set(key,{ at: records.size, record });
        return records.get(key).at;
      });
      return { index, task:payload.task, uses };
    });
    return { protocol:'project-context-batch/v1', project:p.project, tasks,
      context:{ snapshot:p.context.snapshot, records:[...records.values()].map(x=>x.record) } };
  }
  for (const entries of projects.values()) {
    let group=[];
    const flush=()=>{
      if (!group.length) return;
      const payload=make(group);
      if (group.length < 2 || bytes(payload) >= group.reduce((sum,e)=>sum+e.input_bytes,0)) {
        output.push(...group.map(single));
      } else {
        output.push({ index:group[0].index, indices:group.map(e=>e.index), payload, input_bytes:bytes(payload) });
      }
      group=[];
    };
    for (const e of entries) {
      if (group.length && bytes(make([...group,e]))>limit) flush();
      group.push(e);
    }
    flush();
  }
  return output.sort((a,b)=>a.index-b.index);
}
