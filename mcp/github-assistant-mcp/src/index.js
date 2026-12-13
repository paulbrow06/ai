import { timingSafeEqual } from "node:crypto";
import http from "node:http";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { loadEnv } from "./env.js";
import { log } from "./log.js";
import { createGithubServer } from "./server.js";

loadEnv();

const httpMode = process.argv.includes("--http");

function bearerOk(header, secret) {
  const got = Buffer.from(header || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (got.length !== expected.length) return false;
  return timingSafeEqual(got, expected);
}

function allowedHost(req) {
  const host = String(req.headers.host || "").replace(/:\d+$/, "");
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw) return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function jsonRpcError(res, status, code, message) {
  const body = JSON.stringify({
    jsonrpc: "2.0",
    error: { code, message },
    id: null,
  });
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body);
}

async function startStdio() {
  const server = createGithubServer("stdio");
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log("info", "stdio server ready (stdout is JSON-RPC, logs stay here)");
}

async function startHttp() {
  const secret = process.env.MCP_AUTH_TOKEN;
  if (!secret || secret === "change-me") {
    log("error", "Set MCP_AUTH_TOKEN in .env before npm run start:http");
    process.exit(1);
  }

  const port = Number(process.env.PORT || 3000);
  const httpServer = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end("not found");
      return;
    }
    // DNS rebinding: only accept the local host header.
    if (!allowedHost(req)) {
      jsonRpcError(res, 403, -32000, "Host is not allowed");
      return;
    }
    if (!bearerOk(req.headers.authorization, secret)) {
      jsonRpcError(res, 401, -32001, "Unauthorized");
      return;
    }
    if (req.method !== "POST") {
      jsonRpcError(res, 405, -32000, "Method not allowed");
      return;
    }

    // Stateless Streamable HTTP: one short-lived server per POST.
    const server = createGithubServer("http");
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    try {
      const body = await readBody(req);
      await server.connect(transport);
      res.on("close", () => {
        transport.close();
        server.close();
      });
      await transport.handleRequest(req, res, body);
    } catch (error) {
      log("error", error instanceof Error ? error.message : String(error));
      if (!res.headersSent) {
        jsonRpcError(res, 500, -32603, "Internal server error");
      }
    }
  });

  httpServer.listen(port, "127.0.0.1", () => {
    log("info", `streamable HTTP on http://127.0.0.1:${port}/mcp`);
  });
}

if (httpMode) {
  startHttp();
} else {
  startStdio();
}
