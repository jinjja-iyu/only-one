const prompts = {
  en:{
    empty_task:'What would you like me to do?',
    unknown_project:'I do not recognize that project. Which project did you mean?',
    missing_project:'Which project should I use for this request?',
    ambiguous_project:'This could refer to more than one project. Which one should I use, or how should I split it?',
    task_intent_unclear:'What specific change or result do you want for this task?',
    record_reference_unclear:'Which earlier decision, version, or document do you mean?',
    continuation_step_unavailable:'What next step should this project resume?',
    required_context_exceeds_budget:'This needs more context than the current limit allows. Which part should I handle first?',
    output_needs_clarification:'What exact result should this task produce?'
  },
  ko:{
    empty_task:'어떤 일을 해주면 돼?',
    unknown_project:'이 이름으로는 프로젝트를 찾지 못했어. 어느 프로젝트야?',
    missing_project:'어느 프로젝트에 대한 요청이야?',
    ambiguous_project:'여러 프로젝트가 걸려 있어. 어느 쪽인지, 아니면 어떻게 나누면 되는지 알려줘.',
    task_intent_unclear:'이 작업에서 정확히 무엇을 바꾸거나 어떤 결과를 원해?',
    record_reference_unclear:'어떤 이전 결정이나 버전, 문서를 말하는 거야?',
    continuation_step_unavailable:'이 프로젝트에서 어느 단계부터 이어가면 돼?',
    required_context_exceeds_budget:'필요한 기록이 지금 한도에 안 들어가. 어느 부분부터 처리할까?',
    output_needs_clarification:'어떤 결과가 필요한지 한 가지만 더 알려줘.'
  }
};

export function questionsFor(unresolved, language='en') {
  const messages=prompts[language] ?? prompts.en;
  return unresolved.flatMap(issue=>{
    const question=messages[issue.reason];
    return question ? [{
      index:issue.index,reason:issue.reason,question,
      ...(issue.project ? {project:issue.project}:{}),
      ...(issue.candidates?.length ? {options:[...issue.candidates]}:{})
    }] : [];
  });
}

// The host calls this before showing results. A missing or unstructured reply never passes.
export function finalizeResults(plan, outcomes, {language='en',taskLabels={},activeTasks=[]} = {}) {
  if (!Array.isArray(plan?.packets) || !Array.isArray(outcomes)) throw new TypeError('Invalid dispatch result');
  const expected=new Set(plan.packets.flatMap(x=>x.indices));
  const byIndex=new Map();
  for(const o of outcomes){
    if (!o || !expected.has(o.index) || byIndex.has(o.index)) throw new TypeError('Unexpected or duplicated outcome index');
    byIndex.set(o.index,o);
  }
  // Only the host can attest that an admitted task is actually running.
  if(!Array.isArray(activeTasks)) throw new TypeError('Invalid active tasks');
  const running=new Map();
  for(const item of activeTasks){
    if(!item || !expected.has(item.index) || byIndex.has(item.index) || running.has(item.index))
      throw new TypeError('Unexpected or duplicated active task index');
    running.set(item.index,item);
  }
  const inProgress=[];
  const answered=[], questions=questionsFor(plan.unresolved??[],language);
  const blocked=(plan.unresolved??[]).filter(issue=>!questions.some(q=>q.index===issue.index))
    .map(({index,reason})=>({index,reason}));
  for(const index of expected){
    const outcome=byIndex.get(index);
    if(outcome?.status==='answered' && typeof outcome.text==='string' && outcome.text.trim()){
      answered.push({index,text:outcome.text});
    }else if(outcome?.status==='needs_clarification'){
      const custom=typeof outcome.question==='string' && outcome.question.trim() ? outcome.question.trim() : null;
      const base=questionsFor([{index,reason:'output_needs_clarification'}],language)[0];
      questions.push(custom ? {...base,question:custom} : base);
    }else if(running.has(index)){
      const item=running.get(index);
      inProgress.push({index,...(typeof item.text==='string'&&item.text.trim()?{text:item.text.trim()}:{}),
        ...(typeof item.label==='string'&&item.label.trim()?{label:item.label.trim()}:{})});
    }else{
      blocked.push({index,reason:'missing_or_invalid_outcome'});
    }
  }
  const addLabel = entry => {
    const preferred = Object.hasOwn(taskLabels,entry.index) ? taskLabels[entry.index] : null;
    const labels = [preferred,byIndex.get(entry.index)?.label,entry.label];
    const label = labels.find(value => typeof value==='string' && value.trim());
    return label ? {...entry,label:label.trim()} : entry;
  };
  const sort=(a,b)=>a.index-b.index;
  return {answered:answered.sort(sort).map(addLabel),questions:questions.sort(sort).map(addLabel),blocked:blocked.sort(sort).map(addLabel),...(inProgress.length?{inProgress:inProgress.sort(sort).map(addLabel)}:{})};
}
