// Same server, but we write the JSON-RPC messages ourselves.
// Stdio framing in this SDK is one JSON object per line. No Content-Length header.

import { spawn } from "node:child_process";
import { rootDir } from "../src/env.js";

const child = spawn(process.execPath, ["src/index.js"], {
  cwd: rootDir,
  stdio: ["pipe", "pipe", "inherit"],
  env: process.env,
});

let nextId = 1;
const pending = new Map();

function send(method, params, { notify = false } = {}) {
  const message = { jsonrpc: "2.0", method };
  if (!notify) {
    message.id = nextId++;
    pending.set(message.id, method);
  }
  if (params !== undefined) message.params = params;
  child.stdin.write(`${JSON.stringify(message)}\n`);
  console.log("\n>>", JSON.stringify(message));
}

let buffer = "";
child.stdout.on("data", (chunk) => {
  buffer += chunk.toString("utf8");
  let newline = buffer.indexOf("\n");
  while (newline !== -1) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf("\n");
    if (!line) continue;
    console.log("\n<<", line);
    const message = JSON.parse(line);
    if (message.id !== undefined && pending.get(message.id) === "tools/list") {
      child.stdin.end();
    }
  }
});

child.on("exit", (code) => process.exit(code ?? 0));

send("initialize", {
  protocolVersion: "2025-11-25",
  capabilities: {},
  clientInfo: { name: "raw-jsonrpc", version: "0.1.0" },
});
send("notifications/initialized", undefined, { notify: true });
send("tools/list");
