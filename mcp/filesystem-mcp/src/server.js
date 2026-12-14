import fs from "node:fs/promises";
import path from "node:path";
import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  SubscribeRequestSchema,
  UnsubscribeRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import dotenv from "dotenv";
import Groq from "groq-sdk";
import { z } from "zod";

dotenv.config({ quiet: true });

function rootDir() {
  return path.resolve(process.env.FS_ROOT || "sandbox");
}

// Only paths inside FS_ROOT are allowed.
function safePath(rel) {
  const root = rootDir();
  const full = path.resolve(root, rel || ".");
  if (full !== root && !full.startsWith(root + path.sep)) {
    throw new Error("path is outside FS_ROOT");
  }
  return full;
}

function relFromRoot(full) {
  return path.relative(rootDir(), full).split(path.sep).join("/");
}

function fileUri(rel) {
  return "file:///" + rel;
}

async function walk(dir) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

function textResult(data) {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

function errorResult(error) {
  return { isError: true, content: [{ type: "text", text: error.message }] };
}

const server = new McpServer({ name: "filesystem", version: "1.0.0" });
const watched = new Set();

server.registerTool(
  "list_files",
  {
    description: "List files under a folder. Omit path for the root.",
    inputSchema: { path: z.string().optional() },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  async ({ path: rel }) => {
    try {
      const full = safePath(rel);
      const stat = await fs.stat(full);
      if (!stat.isDirectory())
        throw new Error(`${rel} is a file. Use read_file.`);
      const names = await fs.readdir(full);
      const items = [];
      for (const name of names) {
        if (name.startsWith(".")) continue;
        const child = path.join(full, name);
        const info = await fs.stat(child);
        items.push({
          path: relFromRoot(child),
          type: info.isDirectory() ? "dir" : "file",
        });
      }
      return textResult(items);
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "read_file",
  {
    description: "Read one text file.",
    inputSchema: { path: z.string() },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  async ({ path: rel }) => {
    try {
      const full = safePath(rel);
      const stat = await fs.stat(full);
      if (stat.isDirectory())
        throw new Error(`${rel} is a folder. Use list_files.`);
      const content = await fs.readFile(full, "utf8");
      return textResult({ path: rel, content });
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "search_files",
  {
    description: "Find a word in text files under FS_ROOT.",
    inputSchema: { query: z.string() },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
    },
  },
  async ({ query }) => {
    try {
      if (!query) throw new Error("query is required");
      const hits = [];
      for (const full of await walk(rootDir())) {
        const text = await fs.readFile(full, "utf8");
        const lines = text.split("\n");
        lines.forEach((line, index) => {
          if (line.toLowerCase().includes(query.toLowerCase())) {
            hits.push({ path: relFromRoot(full), line: index + 1, text: line });
          }
        });
      }
      return textResult({ query, hits });
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "write_file",
  {
    description: "Create or overwrite one text file inside FS_ROOT.",
    inputSchema: { path: z.string(), content: z.string() },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ path: rel, content }) => {
    try {
      const full = safePath(rel);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, content, "utf8");
      const uri = fileUri(relFromRoot(full));
      if (watched.has(uri)) {
        await server.server.sendResourceUpdated({ uri });
      }
      return textResult({
        path: relFromRoot(full),
        uri,
        bytes: Buffer.byteLength(content),
      });
    } catch (error) {
      return errorResult(error);
    }
  },
);

// Cannot be called alone summerizing needs model when using server.js only.
server.registerTool(
  "summarize_file",
  {
    description:
      "Ask Groq for a short summary of one file. Does not change the file.",
    inputSchema: { path: z.string() },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: true,
    },
  },
  async ({ path: rel }) => {
    try {
      if (!process.env.GROQ_API_KEY) {
        throw new Error(
          "Set GROQ_API_KEY in .env. Create one at https://console.groq.com/keys",
        );
      }
      const content = await fs.readFile(safePath(rel), "utf8");
      const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
      const completion = await groq.chat.completions.create({
        model: "openai/gpt-oss-120b",
        messages: [
          {
            role: "system",
            content: "Summarize the file in two short sentences.",
          },
          { role: "user", content },
        ],
      });
      return textResult({
        path: rel,
        summary: completion.choices[0].message.content,
      });
    } catch (error) {
      return errorResult(error);
    }
  },
);

// Clients can list and read files as resources, and subscribe to changes.
server.registerResource(
  "file",
  new ResourceTemplate("file:///{+path}", {
    list: async () => {
      const files = await walk(rootDir());
      return {
        resources: files.map((full) => ({
          uri: fileUri(relFromRoot(full)),
          name: relFromRoot(full),
          mimeType: "text/plain",
        })),
      };
    },
  }),
  { description: "A text file inside FS_ROOT", mimeType: "text/plain" },
  async (uri) => {
    const rel = decodeURIComponent(uri.pathname.replace(/^\//, ""));
    const text = await fs.readFile(safePath(rel), "utf8");
    return { contents: [{ uri: uri.href, mimeType: "text/plain", text }] };
  },
);

server.server.registerCapabilities({ resources: { subscribe: true } });
server.server.setRequestHandler(SubscribeRequestSchema, async (request) => {
  watched.add(request.params.uri);
  return {};
});
server.server.setRequestHandler(UnsubscribeRequestSchema, async (request) => {
  watched.delete(request.params.uri);
  return {};
});

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("filesystem ready");
