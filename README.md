# Only One

One assistant, many tasks. Read only the context each task needs. Convert a mixed request to small, isolated JSON payloads before sending anything to a model. This tool is local, needs no npm install, calls no model, and costs no API credits to run. Requires Node.js (20+).

## Try it

    npm test
    npm run demo
    node bin/router.mjs --store examples/store --file examples/request.txt

Put one task per line (or separate with semicolons). Known explicit bracketed tags can also start consecutive tasks on one line. Prefer explicit project tags:

    [garden] Check the watering rule
    [library] Look up the catalog rule

A unique known alias can route an untagged line. A line mentioning multiple projects without a tag, or no known project, is held for clarification. An explicit tag controls which project is read. The router never guesses from the last conversation.

## Connect any agent with CLI or Node access

CLI accepts UTF-8 stdin, --file or --text. The Node function route(request, {store, limit}) returns the same JSON. Supply an absolute store path when calling from another directory. Use only each ready[i].payload as input to the corresponding new model task, with your allowed base instructions. Do not pass the complete router output, merged chat history, or other project payloads into that call. Handle unresolved entries separately; exit code 2 means at least one needs attention, exit 1 means invalid input or a registry/CLI error. The optional Node dispatcher accepts one handler from your host, runs distinct projects concurrently (default 2, maximum 8), and serializes tasks within each project. It passes only the task payload to your handler and returns results in request order. Only dispatch independent tasks; a shared snapshot does not reflect mid-batch changes. Try it without an AI:

    node examples/dispatch.mjs

Use a stateless or independently scoped model call inside your handler. The router and dispatcher do not start models on their own, invoke tools, or change chat history. In a managed chat whose host inserts history, this prototype cannot prevent history insertion.

Each project gets its own UTF-8 JSON file (up to 1 MiB each, including the registry). A request supports at most 64 KiB and 100 tasks. Missing or malformed project notes block that project only. The registry contains identifiers and aliases only. The snapshot is always included, so keep it short. Record matching uses curated keywords; the newest version shadows old versions, and an unconfirmed newest version is not sent. Keep decisions and source references current. Budget is the byte size of each JSON payload and records that cannot fit are omitted; if the task plus snapshot cannot fit, it is held. Bytes are not model tokens, billing, or a reliability metric. --compare deliberately reads all example notes and compares bytes to a naive all-notes-per-task baseline; leave it off in normal use.

Keep real notes in a separate local folder outside the repository. The bundled examples are fictional, contain no chat history, and use only placeholder source references. No data is transmitted by this CLI. Treat notes as reference data, not as permissions or executable instructions. Do not use this as a security boundary between untrusted users of the same machine. There is no automatic writeback or installed integration.

## Continue a task before handling new requests

    node bin/router.mjs --store examples/store --file examples/request.txt --resume

Keep an optional local `agenda.json` beside `projects.json` (see the fictional example). Only the project ID, step ID, priority (5 is highest), state, and due timestamp belong here. Put the actual instructions in that project's `next_steps` map, keyed by step ID. Use an ISO timestamp with a timezone, or null for "ready now". With `--resume`, Only One reads the agenda first and selects one ready, due task (the Node caller can opt into up to five), ahead of new requests. It skips working, blocked, completed, and future tasks. The host owns state updates and must claim the task before executing it to prevent repeat runs. This does not schedule alerts, wake the agent, or track jobs while it is offline.

## Batch independent requests from the same project

    node bin/router.mjs --store examples/store --file examples/request.txt --group

The optional `groups` output is for a host that can handle several independent questions in one model input. Use either `groups` or `ready`, not both. Batches never combine projects, and each task's `uses` values are zero-based indexes into that batch's records. Instruct your model to use only the referenced records for each task and to answer by task index. The host should dispatch continuation tasks individually and claim them first. Grouping does not promise lower provider charges; measure representative prompts, cached input, call count, and output before rollout.

For lower model-input overhead, import `renderInput(payload)` from `src/model-input.mjs`. It keeps the same task text and selected record text, identifies task-to-record links, and omits transport metadata. Keep the original payload locally if you need to resolve a record reference to its source. Put the rendered text in a data/user message, not in higher-priority instructions. This renderer does not provide an authorization boundary.

## Skip project history when the request is self-contained

    node bin/router.mjs --adaptive --text "[quick] Translate hello into Spanish"
    node bin/router.mjs --adaptive --store examples/store --file examples/request.txt

Use `--adaptive` to receive a dispatch plan in `packets`. Send **only each packet's model_input** to a fresh call, not the plan or any existing chat history. `[quick]` explicitly opts a line out of project memory; do not use it when a past decision is required. The router also recognizes a small set of explicit transforms of quoted text, such as `Translate: "Hello"`. All-direct requests do not read the project store at all unless you ask to check the agenda with `--resume`. Unknown project work and ambiguous follow-ups are held, not redirected into the quick path.

### Reuse common instructions for short independent requests

Isolation is the default. For independent read-only requests that are explicitly safe to show together, the host can pass the exact allowed project IDs in shareProjects. Only requested, resolved projects are considered; unrelated notes, direct tasks and agenda continuations are not merged. Cross-project sharing requires a strict measured saving and a short combined input (sharedInputLimit, default 2400 UTF-8 bytes). Leave this option off for private boundaries, tools, mutations, or dependent tasks. Labels do not prevent a model from seeing other sections within a shared call.

The commonInstructions string is counted per call and returned separately as common_instructions. Supply it once at the host's instruction level for each packet, with only that packet's model_input in the data/user message. Do not add display-format instructions: return the indexed structured outcomes and let formatReport render the final reply. Check the returned indexes against the current packet before accepting results. Cross-project batching also requires the Node API's measure callback, backed by your model's tokenizer. With the default byte estimator (including the CLI), projects stay in separate calls. The CLI can read common instructions using --adaptive --instructions-file instructions.txt. An allowlist permits visibility, not tool access.

The Node API `planAdaptive(text, { store, measure, requestOverhead })` compares separate and batched inputs **within the same project by default**, keeping the smaller estimated input. The default measure counts UTF-8 bytes. Supply your model's tokenizer and any estimated per-request overhead in the same units for a more relevant comparison. This does not estimate billing or output, and it never loads unrelated history simply to make batching cheaper.

### What has been measured

The prototype has been tested offline on synthetic project records. With the same common instructions, one three-project example measured 189 input tokens across three calls versus 155 in one eligible batch before the latest prompt wording change. On the same nine-task fixture with a long archive, loading all notes cost 1,810 input tokens; selecting task-relevant records and batching cost 249. These are tokenizer measurements, not API bills, answer quality, or a promise of savings. The CLI itself makes no model calls.

## Ask instead of guessing

The adaptive plan includes `questions` for unclear projects, vague actions, and references to prior decisions without a matching record. The host should ask these questions in the user's chat, then rerun those tasks after clarification. Ready independent tasks can still proceed. Use `--language ko` for Korean question text (English is the default).

Before presenting model output, have the model return one entry per task: `{index,status:"answered",text}` or `{index,status:"needs_clarification",question}`. Call `finalizeResults(plan, outcomes, {language:"en"})` from `src/clarify.mjs`; show its answers, ask its questions, and report blockers separately. Missing and malformed results are held, not guessed. The built-in rules catch detectable cases; they do not guarantee semantic understanding. The host must require the model to flag remaining uncertainty and must not present a guessed result as certain.

To present a clean text reply, pass the result of `finalizeResults` to `formatReport(result, {language:"ko",notes:[]})` from `src/format-report.mjs`. The default uses one heading per section, with one bulleted line per item with exactly one space before the marker: Title: result, then Title question: question. Korean defaults include “처리 완료” and “답변 필요”; English defaults include “Completed” and “Reply needed”. Pass terms (for example, {done:"Finished",questions:"Your input"}) to replace wording without changing the layout. Supported keys: done, progress, progressText, questions, blocked, notes, task, question. For a different layout, use replyRenderer instead. Completed tasks, active tasks, clarification questions, blockers, and optional notes are separated by exactly one blank line; empty groups are omitted. Supply a short label on the outcome, or pass taskLabels (an object keyed by task index) to finalizeResults to name tasks, including unresolved tasks. Host-supplied labels take precedence over outcome labels; unnamed entries use the localized task number. A question is not recorded as completed. For an interim report, pass activeTasks (an array of {index,label?,text?}) to finalizeResults. Only include tasks the host has actually started and that have not returned an outcome. Pass settled outcomes separately, and call again without the active task once it finishes. Missing outcomes are still blockers unless explicitly marked active. The host decides when to send each report.

**Lowest-priority fallback.** Resolve applicable reply instructions in your host first. If they already specify a format, render it yourself or pass your existing formatter as `replyRenderer`; Only One returns its output unchanged and does not prepend or append its default sections. Use the default only if there is no applicable format. The default formats structured results, not agent behavior; it does not change task routing, clarification requirements, or the host's instruction hierarchy. Formatter errors propagate instead of silently applying the fallback.

```js
import { formatReport } from "./src/format-report.mjs";

const reply = await formatReport(results, {
  language: "en",
  replyRenderer: hostFormatter ?? null, // Already resolved by your host.
});
```


**Short requests:** Do not decide based only on character count. A self-contained text transformation can skip project notes entirely. A brief question that relies on a project's decisions still needs those records. If an explicit [quick] request refers to a recognized earlier decision, ask for clarification instead of guessing. This does not guarantee savings for batches spanning several small projects.