# Inngest Agents SDK demo: agents, sandboxes and compute

A small, readable demo of five things:

| What | File | Why it matters |
| --- | --- | --- |
| A coding agent | [src/agent.ts](src/agent.ts) | Long-running agents with no serverless timeouts and no hand-rolled checkpointing |
| Threads as loops | [src/agent.ts](src/agent.ts) | Conversations that outlive any single run, with history and an inbox built in |
| Scoring and model experiments | [src/agent.ts](src/agent.ts) (the handler) | A/B test models and score every run without your own tracking tables |
| Sandbox pause and resume | [src/sandbox-pause-resume.ts](src/sandbox-pause-resume.ts) | Freeze a whole VM (disk, memory, processes) and resume it later |
| Deploy to Inngest compute | [Dockerfile](Dockerfile) + [inngest.toml](inngest.toml) | Run the same app on Inngest-managed machines |

[src/client.ts](src/client.ts) is the Inngest client. [src/server.ts](src/server.ts) is a plain `serve()` endpoint on `:8080/api/inngest`, the same locally and on compute. [scripts/send.ts](scripts/send.ts) sends the demo events.

> [!WARNING]
> This demo uses pre-release and experimental APIs. Agents, sandboxes and compute are in beta and may change. Threads on loops comes from [inngest-js#1905](https://github.com/inngest/inngest-js/pull/1905) and needs a recent Dev Server (see [Requirements](#requirements)).

## Requirements

- Node.js 22+
- An [OpenRouter](https://openrouter.ai) API key. The agent calls Claude through OpenRouter.
- An Inngest account with sandboxes enabled (and compute, if you deploy)
- A Dev Server with loop support. At the time of writing, the latest `inngest-cli` release is older than that, so build one from [inngest/inngest](https://github.com/inngest/inngest) `main` ([how](#building-a-dev-server-from-main)) and put the binary at `bin/inngest-dev`.
- For deploying only: Docker with `buildx`

## Run it locally

```bash
npm install
cp .env.example .env   # add your OPENROUTER_API_KEY
```

Terminal 1, the app:

```bash
npm run dev
```

Terminal 2, the Dev Server (UI at http://localhost:8288):

```bash
npm run inngest
```

## Walkthrough

### 1. The agent

Open [src/agent.ts](src/agent.ts) and start with the config (sections 1 to 3):

- `eventType` is the message, and `threadId` picks the conversation.
- `sandbox({ tools: { run, read, write, edit } })` gives the model a VM to write and run code in.
- The model goes through OpenRouter: the SDK's `anthropic()` adapter gets an Anthropic client pointed at OpenRouter's Anthropic-compatible API. Change the model strings to use any models OpenRouter serves.
- `agents.agent({ ... })` wires up the model, system prompt and sandbox. You don't write the agent loop: the SDK runs the model and tool loop, and **every model call and tool call is its own durable step**.

Key points:

- **No timeouts.** Each step is its own short request, so a slow model call or a 40-turn run never has to fit in one function's time limit.
- **Checkpointing is built in.** A crash or redeploy resumes from the last completed step.

Send it work:

```bash
npm run send -- agent "Write a Python script that prints the first 20 primes and run it"
```

In the Dev Server, one message touches three functions:

- `coder-route` takes the event and hands it to the thread for its key.
- `coder-thread` is the thread, running as a loop. It appends the message to the thread's log and starts a run.
- `coder` is the run itself. Open its trace: each model turn and each `workspace_write` / `workspace_run` call is a separate step.

### 2. Threads are loops

`thread: (event) => event.data.threadId` is a typed function that gives each message its thread key. Each thread is a long-lived loop that keeps the history and acts as the agent's inbox:

- A run never sits waiting. It reads what's unread, does the work, and ends.
- When the next message arrives, the thread starts a new run with the saved history.
- Messages that arrive mid-run are picked up before the run's next model call.

Send a follow-up on the **same thread**:

```bash
npm run send -- agent "Now change it to print the first 100 and run it again"
```

The agent remembers the conversation, and the file it wrote is still in the sandbox. When a run ends, the thread keeps its sandbox warm for 5 minutes, so a quick follow-up starts instantly. After that the thread **pauses** it (`idle: "pause"`), and the next message **resumes** it with files and installed packages intact. None of that is code you write.

### 3. Scoring and experiments

Scroll to the handler at the bottom of [src/agent.ts](src/agent.ts). For each message:

- `group.experiment("model", ...)` picks a variant with `experiment.weighted({ sonnet: 50, haiku: 50 })`. The pick is memoized as a step, so a retry always uses the same model.
- `loop.with({ model })` runs the same agent loop with the chosen model.
- `score({ completed, turns, tool_errors })` writes basic code-based scores on the run. Inside an experiment they're credited to the variant.
- The SDK also records `agent.input_tokens`, `agent.output_tokens`, `agent.model_ms` and `agent.tool_calls` on its own.

Send a few tasks on different threads so both variants get picked:

```bash
for t in 1 2 3 4; do npm run send -- agent "Write fib.py that prints the first 15 Fibonacci numbers, run it, and give me the output" exp-$t; done
```

In each run's trace, look for the `model` step (which variant was picked) and the `score:completed,turns,tool_errors` step. From here you can shift the weights toward the better variant, or swap `experiment.weighted` for `experiment.bucket(userId)` to keep each user on one variant.

### 4. Sandbox pause and resume

[src/sandbox-pause-resume.ts](src/sandbox-pause-resume.ts) shows the primitive under the agent's sandbox:

1. Create a sandbox and write a file.
2. Start a background process that counts up once a second.
3. **Pause** the whole VM, then `step.sleep` for a minute. Nothing runs and no server holds a connection open.
4. **Resume** it and read the counter and the file.

```bash
npm run send -- pause-resume
```

Example output from a real run:

```json
{ "sameSandbox": true, "before": "11", "after": "13", "notes": "written before the pause" }
```

A minute went by, but the counter only moved by about two: the process was frozen mid-run and picked up where it left off. Pause keeps the same sandbox ID, filesystem, memory and running processes, and paused time doesn't count toward the sandbox's active runtime.

### 5. Deploy to Inngest compute

[Dockerfile](Dockerfile) and [inngest.toml](inngest.toml) are all it takes: a normal container, and a TOML file that says "serve on 8080 at /api/inngest".

```bash
npx inngest-cli@latest login
npm run deploy   # reads OPENROUTER_API_KEY from .env
```

That builds the image, uploads it, and Inngest runs it and syncs the functions. Open **Apps** in the dashboard to see `agents-sdk-demo`, then send the same events to run it on compute.

Notes:

- Compute is in beta and has to be enabled on your account.
- `npm run deploy` passes the OpenRouter key as a Docker build arg, which bakes it into the image. That's a demo shortcut, not something to do in production.
- Threads on loops needs loop support in the executor your app runs against.

## Building a Dev Server from main

```bash
git clone --depth 1 https://github.com/inngest/inngest.git && cd inngest
cd ui/apps/dev-server-ui && pnpm install --frozen-lockfile && pnpm build && cp -r dist/* ../../../pkg/devserver/static/ && cd ../../..
mkdir -p internal/embeddocs/website/pages/docs && echo "# docs" > internal/embeddocs/website/pages/docs/README.md
CGO_ENABLED=0 go build -mod=vendor -o inngest-dev ./cmd/
```

Copy `inngest-dev` into this repo's `bin/` folder. The placeholder file stands in for the docs submodule, which a plain clone leaves empty. It only affects the Dev Server's built-in docs search.

## Docs

- Agents SDK: https://www.inngest.com/docs/labs/agents/overview
- Sandboxes: https://www.inngest.com/docs/sandboxes/overview
- Pause and resume: https://www.inngest.com/docs/sandboxes/features/pause-and-resume
