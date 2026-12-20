// Untrusted note text remains data. The host supplies its own instruction/permission layer.
export function renderInput(payload) {
  const records=payload?.context?.records;
  const snapshot=payload?.context?.snapshot;
  if (!Array.isArray(records) || typeof snapshot?.text !== 'string' ||
      typeof payload.project !== 'string') throw new TypeError('Invalid project payload');
  const lines=['Project ' + JSON.stringify(payload.project), 'Overview ' + JSON.stringify(snapshot.text)];
  for (const [i,r] of records.entries()) {
    if (typeof r?.text !== 'string') throw new TypeError('Invalid context record');
    lines.push('R'+i+' '+JSON.stringify(r.text));
  }
  if (payload.protocol==='project-context-batch/v1') {
    if (!Array.isArray(payload.tasks) || !payload.tasks.length) throw new TypeError('Invalid batch');
    lines.push('Answer each task by index using its listed R records.');
    for(const {index,task,uses} of payload.tasks){
      if (!Number.isSafeInteger(index) || typeof task !== 'string' || !Array.isArray(uses) ||
          uses.some(x=>!Number.isSafeInteger(x)||x<0||x>=records.length))
        throw new TypeError('Invalid batch task');
      lines.push(index+' ['+uses.map(i=>'R'+i).join(',')+'] '+JSON.stringify(task));
    }
  } else if (payload.protocol==='project-context/v1' && typeof payload.task==='string') {
    lines.push('Task '+JSON.stringify(payload.task));
  } else {
    throw new TypeError('Invalid payload protocol');
  }
  return lines.join('\n');
}
