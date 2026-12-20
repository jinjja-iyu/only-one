const labels={
  en:{done:'Completed',progress:'In progress',progressText:'Still working on it.',questions:'Reply needed',blocked:'Could not complete',task:'Task',question:'question',notes:'Note',
      blockers:{project_notes_unavailable:'the project records could not be opened',missing_or_invalid_outcome:'no valid result was returned'}},
  ko:{done:'처리 완료',progress:'처리 중',progressText:'진행 중이야.',questions:'답변 필요',blocked:'완료하지 못한 일',task:'작업',question:'질문',notes:'참고',
      blockers:{project_notes_unavailable:'프로젝트 기록을 열 수 없었어',missing_or_invalid_outcome:'유효한 결과를 받지 못했어'}}
};

const oneLine = text => String(text).trim().replace(/\s*[\r\n]+\s*/g,' ');
const byIndex = (a,b) => a.index-b.index;

/**
 * Render the default reply only when the host has no applicable reply policy.
 * The host resolves its own instruction hierarchy and passes its chosen renderer.
 */
export function formatReport(result,{language='en',notes=[],replyRenderer=null,terms={}}={}){
  if(replyRenderer!==null){
    if(typeof replyRenderer!=='function') throw new TypeError('replyRenderer must be a function');
    return replyRenderer(result,{language,notes});
  }
  if(!Array.isArray(result?.answered)||!Array.isArray(result?.questions)||!Array.isArray(result?.blocked)||!Array.isArray(notes)||(result.inProgress!==undefined&&!Array.isArray(result.inProgress)))
    throw new TypeError('Invalid report');
  const t={...(labels[language]??labels.en)};
  for(const key of ['done','progress','progressText','questions','blocked','task','question','notes']){
    const value=terms?.[key];
    if(typeof value==='string'&&value.trim()) t[key]=oneLine(value);
  }
  const taskLabel = x => (typeof x.label==='string' && oneLine(x.label).replace(/[:：]+$/u,'').trim()) || t.task+' '+(x.index+1);
  const line = (label,text) => label+': '+oneLine(text);
  const section = (header,entries) => entries.length ? [header,...entries.map(entry=>' - '+entry)].join('\n') : '';
  return [
    section(t.done,[...result.answered].sort(byIndex).map(x=>line(taskLabel(x),x.text))),
    section(t.progress,[...(result.inProgress??[])].sort(byIndex).map(x=>line(taskLabel(x),x.text??t.progressText))),
    section(t.questions,[...result.questions].sort(byIndex).map(x=>line(taskLabel(x)+' '+t.question,x.question))),
    section(t.blocked,[...result.blocked].sort(byIndex).map(x=>line(taskLabel(x),t.blockers[x.reason]??x.reason))),
    section(t.notes,notes.filter(n=>typeof n==='string'&&n.trim()).map(oneLine)),
  ].filter(Boolean).join('\n\n');
}
