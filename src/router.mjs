import { open } from 'node:fs/promises';
import { resolve } from 'node:path';

export const bytes = value => Buffer.byteLength(JSON.stringify(value), 'utf8');
const normalize = value => value.normalize('NFKC').toLowerCase().trim();
const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_REQUEST_BYTES = 64 * 1024;
const MAX_TASKS = 100;
const read = async path => {
  const handle = await open(path, 'r');
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES)
      throw new Error('Store files must be regular files at most 1 MiB');
    const chunks = [];
    let length = 0;
    while (true) {
      const chunk = Buffer.allocUnsafe(Math.min(16384, MAX_FILE_BYTES + 1 - length));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (!bytesRead) break;
      length += bytesRead;
      if (length > MAX_FILE_BYTES) throw new Error('Store file exceeds 1 MiB');
      chunks.push(chunk.subarray(0, bytesRead));
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length));
    return JSON.parse(text);
  } finally {
    await handle.close();
  }
};
const termsOf = project => [project.id, ...project.aliases].map(normalize);
const hasTerm = (text, term) => {
  if (!/^[a-z0-9_-]+$/.test(term)) return text.includes(term);
  return new RegExp('(^|[^a-z0-9_-])' + term + '($|[^a-z0-9_-])').test(text);
};

async function registryAt(store) {
  const entries = await read(resolve(store, 'projects.json'));
  const ids = new Set();
  const aliases = new Map();
  if (!Array.isArray(entries) || !entries.length) throw new Error('Missing project registry');
  for (const p of entries) {
    if (!p || typeof p.id !== 'string' || !/^[a-z][a-z0-9_-]{0,39}$/.test(p.id) || ids.has(p.id) ||
        !Array.isArray(p.aliases) || p.aliases.some(a => typeof a !== 'string' || !normalize(a))) {
      throw new Error('Invalid project registry');
    }
    ids.add(p.id);
    for (const a of termsOf(p)) {
      if (aliases.has(a) && aliases.get(a) !== p.id) throw new Error('Duplicate project alias: ' + a);
      aliases.set(a, p.id);
    }
  }
  return { entries, aliases };
}

function vagueAction(text, projectAliases = []) {
  let s = normalize(text).replace(/[.!?。]+$/u,'').trim();
  for (const alias of projectAliases) {
    const a=normalize(alias);
    if (s.startsWith(a+' ')) {s=s.slice(a.length).trim(); break;}
  }
  return /^(?:(?:그거|이거|저거|그것|이것|저것|아까 거|지난번 거|아까 것|지난번 것|그대로|지난번대로|아까처럼|이어서|계속)(?:\s*(?:좀\s*)?(?:해|해줘|해주세요|진행|진행해|진행해줘|계속해|처리해|처리해줘|확인해|확인해줘))?|(?:좀\s*)?(?:해줘|해주세요|진행해|계속해|처리해줘|확인해줘)|do (?:it|this|that)|continue(?: it| this| that)?|same as before|check (?:it|this|that))$/u.test(s);
}
const requestedOlderVersion = text => /(?:이전|옛날|예전|구|다른)\s*버전|\b(?:old|older|previous|different)\s+version\b|\bv\d+\b/iu.test(text);
const historicalReference = text =>
  /지난번|아까\s*(?:정한|말한|했던|쓴|보낸)|이전에\s*(?:정한|말한|했던|쓴|보낸)|(?:earlier|previous|last)\s+(?:decision|rule|draft|version)|as (?:before|discussed)/iu.test(text);

function quickIntent(line) {
  const marked = /^\[quick\](?:\s+|$)(.*)$/iu.exec(line);
  if (marked) {
    const text = marked[1].trim();
    // A short or manually marked request must not invent a past decision.
    if (historicalReference(text)) return {text,quick:true,reason:'record_reference_unclear'};
    return !text ? { text, quick:true, reason:'empty_task' } : vagueAction(text) ? {text,quick:true,reason:'task_intent_unclear'} : { text, direct:true };
  }
  // Only bypass automatically for a named transformation of supplied, quoted text.
  const safe = /^(translate|summarize|rewrite|번역|요약|문장 다듬기)\s*:\s*("(?:[^"\\]|\\.)+")$/iu.exec(line);
  if (!safe) return null;
  try { if (JSON.parse(safe[2]).trim()) return { text:line, direct:true }; } catch {}
  return null;
}

function splitTasks(request, entries, aliases, adaptive = false) {
  const segments = request.split(/\r\n|\r|\n/).flatMap(line =>
    adaptive && quickIntent(line.trim()) ? [line] : line.split(';')).flatMap(raw => {
    const line = raw.trim();
    if (!line) return [];
    // Also support consecutive explicit registered tags on the same line.
    // Leave bracketed reference text alone when the line is not explicitly tagged.
    const first = /^\[([^\]]+)\]/u.exec(line);
    if (!first || !aliases.has(normalize(first[1]))) return [line];
    const cuts = [...line.matchAll(/\s+\[([^\]]+)\]\s*/gu)]
      .filter(m => m.index >= first[0].length && aliases.has(normalize(m[1])))
      .map(m => m.index);
    return [0, ...cuts].map((start, i) => line.slice(start, cuts[i] ?? line.length).trim());
  });
  return segments.map(line => {
    const quick = adaptive && quickIntent(line);
    if (quick) return quick;
    const label = /^\[([^\]]+)\]\s*|^([a-z][a-z0-9_-]*)\s*:\s*/i.exec(line);
    const text = label ? line.slice(label[0].length).trim() : line;
    if (!text) return { text, reason: 'empty_task' };
    if (label) {
      const project = aliases.get(normalize(label[1] || label[2]));
      return project ? { project, text } : { text, reason: 'unknown_project' };
    }
    const candidates = entries.filter(p => termsOf(p).some(a => hasTerm(normalize(text), a))).map(p => p.id);
    return candidates.length === 1 ? { project: candidates[0], text } :
      { text, reason: candidates.length ? 'ambiguous_project' : 'missing_project', candidates };
  });
}

async function loadNotes(store, project) {
  const data = await read(resolve(store, project + '.json'));
  if (!data || data.project !== project || !data.snapshot || !Array.isArray(data.records))
    throw new Error('Project note mismatch or invalid note: ' + project);
  if (typeof data.snapshot.text !== 'string' || typeof data.snapshot.source !== 'string')
    throw new Error('Invalid snapshot: ' + project);
  const versions = new Set();
  for (const r of data.records) {
    if (!r || typeof r !== 'object') throw new Error('Invalid record: ' + project);
    const key = JSON.stringify([r.key, r.version]);
    if (typeof r.key !== 'string' || !r.key || !Number.isSafeInteger(r.version) || r.version < 1 ||
        versions.has(key) || typeof r.text !== 'string' || typeof r.source !== 'string' ||
        typeof r.status !== 'string' || !Array.isArray(r.terms) ||
        r.terms.some(t => typeof t !== 'string' || !normalize(t))) throw new Error('Invalid record: ' + project);
    versions.add(key);
  }
  return data;
}

const recordView = ({ key, version, text, source, status }) => ({ key, version, text, source, status });
async function agendaAt(store, projects, now, max) {
  let entries;
  try { entries = await read(resolve(store, 'agenda.json')); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  if (!Array.isArray(entries) || entries.length > MAX_TASKS) throw new Error('Invalid agenda');
  const seen = new Set();
  const safeId = /^[a-z][a-z0-9_-]{0,63}$/;
  for (const e of entries) {
    if (!e || typeof e.id !== 'string' || !safeId.test(e.id) || seen.has(e.id) ||
        !projects.has(e.project) || typeof e.step !== 'string' || !safeId.test(e.step) ||
        !Number.isInteger(e.priority) || e.priority < 1 || e.priority > 5 ||
        !['ready','working','blocked','completed'].includes(e.state) ||
        !(e.due_at === null || (typeof e.due_at === 'string' &&
          /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(e.due_at) &&
          Number.isFinite(Date.parse(e.due_at))))) throw new Error('Invalid agenda entry');
    seen.add(e.id);
  }
  const when = e => e.due_at === null ? -Infinity : Date.parse(e.due_at);
  return entries
    .filter(e => e.state === 'ready' && when(e) <= now)
    .sort((a,b)=> b.priority-a.priority || (when(a) === when(b) ? a.id.localeCompare(b.id,'en') : when(a)-when(b)))
    .slice(0,max);
}

function pack(task, note, limit) {
  const payload = { protocol: 'project-context/v1', project: task.project, task: task.text,
    context: { snapshot: { text: note.snapshot.text, source: note.snapshot.source }, records: [] } };
  if (task.continuation_id) payload.continuation_id = task.continuation_id;
  if (bytes(payload) > limit)
    return { project: task.project, reason: 'required_context_exceeds_budget', required_bytes: bytes(payload) };
  const latest = new Map();
  for (const r of note.records) {
    if (!latest.has(r.key) || latest.get(r.key).version < r.version) latest.set(r.key, r);
  }
  const request = normalize(task.text);
  const matches = [...latest.values()].filter(r => r.status === 'confirmed')
    .map(r => ({ r, score: new Set(r.terms.map(normalize).filter(t => hasTerm(request, t))).size }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score || (a.r.key < b.r.key ? -1 : 1));
  for (const { r } of matches) {
    payload.context.records.push(recordView(r));
    if (bytes(payload) > limit) payload.context.records.pop();
  }
  return { payload, input_bytes: bytes(payload), matched_records: matches.length,
    omitted_for_budget: matches.length - payload.context.records.length };
}

export async function route(request, { store, limit = 1600, compare = false, resume = false,
  now = Date.now(), maxResume = 1, adaptive = false } = {}) {
  if (typeof request !== 'string' || (!resume && !request.trim())) throw new Error('Empty request');
  if (resume && (!Number.isFinite(now) || !Number.isInteger(maxResume) || maxResume < 1 || maxResume > 5))
    throw new Error('Invalid agenda limits');
  if (Buffer.byteLength(request, 'utf8') > MAX_REQUEST_BYTES) throw new Error('Request exceeds 64 KiB');
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Budget must be a positive integer');
  const result = { protocol: 'project-context/v1', ready: [], unresolved: [] };
  if (adaptive) {
    result.direct = [];
    const draft = splitTasks(request, [], new Map(), true);
    if (draft.length > MAX_TASKS) throw new Error('Request exceeds 100 tasks');
    if (!resume && draft.length && draft.every(t=>t.direct || t.quick)) {
      for (const [index,t] of draft.entries()){
        if (t.direct) result.direct.push({index,task:t.text});
        else result.unresolved.push({index,text:t.text,reason:t.reason});
      }
      return result; // No project registry, agenda, or notes opened.
    }
  }
  if (typeof store !== 'string' || !store.trim()) throw new Error('Project tasks require --store');
  const { entries, aliases } = await registryAt(store);
  const supplied = splitTasks(request, entries, aliases, adaptive);
  let continuations = [];
  if (resume) {
    try {
      const agenda = await agendaAt(store, new Set(entries.map(p => p.id)), now, maxResume);
      continuations = agenda.map(a => ({ project:a.project, step:a.step, continuation_id:a.id }));
    } catch {
      result.warnings = ['agenda_unavailable'];
    }
  }
  const tasks = [...continuations, ...supplied];
  if (!tasks.length && !resume) throw new Error('No tasks found');
  if (tasks.length > MAX_TASKS) throw new Error('Request exceeds 100 tasks');
  const notes = new Map();
  const getNote = async id => {
    if (!notes.has(id)) notes.set(id, loadNotes(store, id));
    return notes.get(id);
  };
  for (const [index, task] of tasks.entries()) {
    if (task.direct) { result.direct.push({ index,task:task.text }); continue; }
    if (!task.project) { result.unresolved.push({ index, ...task }); continue; }
    const aliasesForTask = termsOf(entries.find(p=>p.id===task.project));
    if (!task.continuation_id && vagueAction(task.text,aliasesForTask)){
      result.unresolved.push({index,project:task.project,reason:'task_intent_unclear'});
      continue;
    }
    let note;
    try { note = await getNote(task.project); }
    catch { result.unresolved.push({ index, project: task.project, reason: 'project_notes_unavailable' }); continue; }
    if (task.continuation_id) {
      const step = note.next_steps && Object.hasOwn(note.next_steps, task.step) && note.next_steps[task.step];
      if (typeof step !== 'string' || !step.trim()) {
        result.unresolved.push({ index, project: task.project, continuation_id: task.continuation_id, reason: 'continuation_step_unavailable' });
        continue;
      }
      task.text = step;
    }
    const packed = pack(task, note, limit);
    if (packed.payload && (requestedOlderVersion(task.text) || (historicalReference(task.text) && packed.matched_records!==1))) {
      result.unresolved.push({index,project:task.project,reason:'record_reference_unclear'});
      continue;
    }
    if (packed.payload && historicalReference(task.text) && !packed.payload.context.records.length) {
      result.unresolved.push({index,project:task.project,reason:'required_context_exceeds_budget'});
      continue;
    }
    (packed.payload ? result.ready : result.unresolved).push({ index, ...packed });
  }
  if (compare && result.ready.length) {
    // Explicit benchmark only: compares the same tasks with full notes attached.
    const full = [];
    for (const { id } of entries) {
      try { full.push(await getNote(id)); }
      catch { result.comparison = { unavailable: 'one_or_more_project_notes_unavailable' }; return result; }
    }
    const scoped = result.ready.reduce((sum, x) => sum + x.input_bytes, 0);
    const baseline = result.ready.reduce((sum, x) => sum + bytes({ ...x.payload, context: full }), 0);
    result.comparison = { baseline_bytes: baseline, scoped_bytes: scoped,
      reduction_percent: Math.round(1000 * (1 - scoped / baseline)) / 10, unit: 'UTF-8 JSON bytes' };
  }
  return result;
}
