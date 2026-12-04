// Usage:
//   npx tsx scripts/send.ts agent "Write a Python script that prints the first 20 primes and run it"
//   npx tsx scripts/send.ts agent "Now make it print the first 100"   (same thread, same sandbox)
//   npx tsx scripts/send.ts pause-resume
import { inngest } from "../src/client.js";

const [kind, message = "", threadId = "demo-thread-1"] = process.argv.slice(2);

if (kind === "agent") {
  await inngest.send({ name: "agent/task.requested", data: { threadId, message } });
} else if (kind === "pause-resume") {
  await inngest.send({ name: "demo/sandbox.pause-resume", data: {} });
} else {
  console.error('usage: send.ts agent "<message>" [threadId] | send.ts pause-resume');
  process.exit(1);
}
console.log("sent", kind);
