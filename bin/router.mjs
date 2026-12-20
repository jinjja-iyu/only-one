import { parseArgs } from 'node:util';
import { createReadStream } from 'node:fs';
import { MAX_REQUEST_BYTES, route } from '../src/router.mjs';
import { groupReady } from '../src/group.mjs';
import { planAdaptive } from '../src/adaptive.mjs';

async function readRequest(stream) {
  let size = 0;
  const chunks = [];
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > MAX_REQUEST_BYTES) throw new Error('Request exceeds 64 KiB');
    chunks.push(chunk);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size));
}
try {
  const { values: a } = parseArgs({ options: {
    store: { type: 'string' }, text: { type: 'string' }, file: { type: 'string' },
    limit: { type: 'string', default: '1600' }, compare: { type: 'boolean' }, resume: { type: 'boolean' }, group: { type: 'boolean' }, adaptive: { type: 'boolean' }, language: { type: 'string', default: 'en' }, help: { type: 'boolean' },
    'instructions-file': { type: 'string' }
  } });
  if (a.help) console.log('node bin/router.mjs --store DIR [--text REQUEST | --file REQUEST.txt] [--limit BYTES] [--compare] [--resume] [--group | --adaptive] [--language LANG] [--instructions-file FILE]\nOmit --text and --file to read UTF-8 request from stdin.');
  else {
    if ((!a.store && !a.adaptive) || (a.text !== undefined && a.file !== undefined) || (a.adaptive && a.group))
      throw new Error('Use --store for project tasks; choose at most one input source and one dispatch mode');
    if (!a.adaptive && a['instructions-file'])
      throw new Error('Common instructions require --adaptive');
    const commonInstructions = a['instructions-file']
      ? await readRequest(createReadStream(a['instructions-file'])) : '';
    let request = a.text;
    if (a.file !== undefined) request = await readRequest(createReadStream(a.file));
    if (request === undefined) request = await readRequest(process.stdin);
    const result = await (a.adaptive ? planAdaptive : route)(request.replace(/^\uFEFF/, ''), { store: a.store, limit: Number(a.limit), compare: a.compare, resume: a.resume, language: a.language, commonInstructions });
    if (a.group) result.groups = groupReady(result,{limit:Number(a.limit)});
    console.log(JSON.stringify(result, null, 2));
    if (result.unresolved.length || result.warnings?.length) process.exitCode = 2;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
