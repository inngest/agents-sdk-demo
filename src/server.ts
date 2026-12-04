import http from "node:http";
import { serve } from "inngest/node";
import { agents, inngest } from "./client.js";
import "./agent.js";
import { sandboxPauseResume } from "./sandbox-pause-resume.js";

const handler = serve({
  client: inngest,
  functions: [...agents.functions(), sandboxPauseResume],
});

// Inngest compute calls this on :8080/api/inngest. Locally it's the same.
http
  .createServer((req, res) => {
    if (req.url?.startsWith("/api/inngest")) return handler(req, res);
    res.statusCode = 404;
    res.end();
  })
  .listen(8080, () => console.log("listening on :8080/api/inngest"));
