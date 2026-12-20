# Only One

**One agent, many projects. Only the notes each task needs.**

Only One is a local CLI and Node.js library for preparing model input. When a request spans several projects, it splits the request into tasks and looks up notes for each task's project. If it can't tell which project you mean, it flags the task for clarification rather than guessing.

## Try it

Clone the repository and run this from its root. Tested with Node.js 24. No package installation or API key is needed for this example.

```sh
node bin/router.mjs --adaptive --store examples/store --file examples/request.txt
```

The example asks about a garden's watering rule, a library's catalog, and a studio's tools. It prints three separate model inputs in a JSON plan. The garden input includes the current watering rule, not the library or studio notes. All example projects are fictional.

## Use it with your agent

Write one task per line and add a project tag:

```text
[garden] What is the watering rule?
[library] Check the catalog rule.
```

Keep a short snapshot and keyword-tagged records for each project. A self-contained request, such as a translation, can skip project notes. A short question about an earlier decision still needs its project context.

For an offline Node.js integration example, run `node examples/dispatch.mjs`. Its mock task handler prints which records it received. If you use the adaptive plan instead, send only each packet's `model_input` to a fresh model call, not the whole plan or chat history. Use `indices` to match replies back to the original tasks. See the [integration guide](GUIDE.md) for setup, clarification, and optional batching.

## Measure input size

Run `npm run demo` to compare task-specific inputs against a baseline that attaches all bundled notes to every task. The `comparison` field reports UTF-8 JSON bytes for that fixture, not model tokens or API charges. The local tool makes no model calls. Measure token use, answer quality, and cost with your own model and workloads.

## What it does not do

Only One does not install into a chat app, keep notes up to date, or override any history added by a host. Keep real notes outside this repository. Project routing is not a security boundary.

## Tests

```sh
npm test
```
