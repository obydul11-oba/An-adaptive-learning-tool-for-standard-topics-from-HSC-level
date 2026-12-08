import { spawn } from "node:child_process";

const tsxBin = process.platform === "win32" ? "npx.cmd" : "npx";

function startChild(name: string, entry: string) {
  const proc = spawn(tsxBin, ["tsx", "watch", entry], {
    stdio: ["ignore", "pipe", "pipe"],
  });

  proc.stdout.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split("\n")) {
      if (line) console.log(`[${name}] ${line}`);
    }
  });

  proc.stderr.on("data", (chunk: Buffer) => {
    for (const line of chunk.toString("utf8").split("\n")) {
      if (line) console.error(`[${name}] ${line}`);
    }
  });

  return proc;
}

const api = startChild("api", "src/server.ts");
const worker = startChild("worker", "src/worker.ts");

function shutdown(signal: NodeJS.Signals) {
  api.kill(signal);
  worker.kill(signal);
  setTimeout(() => process.exit(0), 500).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

api.on("exit", (code) => {
  if (code && code !== 0) {
    worker.kill("SIGTERM");
    process.exit(code);
  }
});

worker.on("exit", (code) => {
  if (code && code !== 0) {
    api.kill("SIGTERM");
    process.exit(code);
  }
});
