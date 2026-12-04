import Anthropic from "@anthropic-ai/sdk";
import { eventType, experiment } from "inngest";
import { anthropic, sandbox } from "inngest/experimental/agents";
import { z } from "zod";
import { agents } from "./client.js";

// 1. The event that talks to the agent. Same threadId = same conversation.
export const taskRequested = eventType("agent/task.requested", {
  schema: z.object({ threadId: z.string(), message: z.string() }),
});

// 2. A sandbox: a VM the model can run code in. Nothing starts until it's used.
const workspace = sandbox({
  id: "workspace",
  tools: {
    run: sandbox.tools.run,
    read: sandbox.tools.read,
    write: sandbox.tools.write,
    edit: sandbox.tools.edit,
  },
});

// Models, through OpenRouter's Anthropic-compatible API.
// Swap the model strings for any models OpenRouter serves.
const openrouter = new Anthropic({
  baseURL: "https://openrouter.ai/api",
  authToken: process.env.OPENROUTER_API_KEY,
  apiKey: null,
});
const sonnet = anthropic({ model: "anthropic/claude-sonnet-5.5", client: openrouter });
const haiku = anthropic({ model: "anthropic/claude-haiku-5.5", client: openrouter });







// 3. The agent. Every model call and tool call is its own durable step.
export const coder = agents.agent(
  {
    id: "coder",
    triggers: [taskRequested],
    // The thread key: same threadId = same conversation. Each thread is a
    // loop that holds the history and starts a run whenever a message arrives.
    thread: (event) => event.data.threadId,
    card: {
      description: "Writes and runs code in a sandbox.",
      share: "team",
    },
    model: sonnet,
    discovery: true,
    system:
      "You are a coding agent. Do the work in your workspace sandbox: " +
      "write files, run them, and report what happened.",
    sandboxes: {
      // idle: "pause" (the default) pauses this sandbox when a run ends and
      // resumes it, files and installed packages intact, on the thread's next run.
      workspace: { sandbox: workspace, idle: "pause" },
    },
    // The tools share one sandbox, so run them in order (write, then run).
    loop: { parallelTools: false },
  },








  // 4. Experiment + scoring. For each message, A/B test two models and score
  //    the result. Scores land on the run and are credited to the variant.
  async ({ inbox, loop, group, score }) => {
    let answer = "";

    for await (const batch of inbox.batches()) {
      const { result } = await group.experiment("model", {
        variants: {
          sonnet: () => loop.with({ model: sonnet })(batch),
          haiku: () => loop.with({ model: haiku })(batch),
        },
        select: experiment.weighted({ sonnet: 50, haiku: 50 }),
      });

      // Basic, code-based scores. The SDK also records agent.input_tokens,
      // agent.output_tokens, agent.model_ms and agent.tool_calls on its own.
      await score({
        completed: result.end === "done",
        turns: result.turns,
        tool_errors: result.toolCalls.filter((call) => call.isError).length,
      });

      answer = result.text;
    }

    return answer;
  },
);
