import { Inngest } from "inngest";
import { inboxMiddleware, sandboxMiddleware } from "inngest/experimental";
import { createAgents } from "inngest/experimental/agents";

// One Inngest client for the whole app. The middleware turns on
// agent inboxes (threads) and durable sandboxes.
export const inngest = new Inngest({
  id: "agents-sdk-demo",
  middleware: [inboxMiddleware(), sandboxMiddleware()],
});

export const agents = createAgents(inngest);
