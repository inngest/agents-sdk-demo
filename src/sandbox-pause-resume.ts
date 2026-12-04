import { eventType } from "inngest";
import { inngest } from "./client.js";

const demoRequested = eventType("demo/sandbox.pause-resume");

// Pause and resume, step by step. A counter process runs in the sandbox,
// we pause the whole VM for a minute, then resume it: same sandbox ID,
// same files, same memory, and the process keeps counting where it left off.
export const sandboxPauseResume = inngest.createFunction(
  { id: "sandbox-pause-resume", triggers: [demoRequested] },
  async ({ step, runId }) => {


    const sb = await step.sandbox.create("create", {
      name: `pause-demo-${runId}`,
      vcpu: 1,
      memoryMb: 1024,
    });



    await sb.files.write("write-notes", {
      path: "/tmp/notes.txt",
      data: "written before the pause\n",
    });
    await sb.processes.start("start-counter", {
      command: ["sh", "-c", "i=0; while true; do i=$((i+1)); echo $i > /tmp/count; sleep 1; done"],
    });
    await step.sleep("let-it-count", "10s");
    const before = await sb.$`cat /tmp/count`.text();






    // Pause: the VM is frozen. Nothing runs, nothing is billed, no server waits.
    const paused = await sb.pause("pause");
    await step.sleep("sleep-while-paused", "1m");
    const running = await paused.resume("resume");





    const after = await running.$`cat /tmp/count`.text();
    const notes = await running.$`cat /tmp/notes.txt`.text();

    await running.destroy("destroy");
    return { sandboxId: running.id, sameSandbox: running.id === sb.id, before, after, notes };
  },
);
