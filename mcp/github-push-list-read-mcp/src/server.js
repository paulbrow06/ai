import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import dotenv from "dotenv";
dotenv.config({ quiet: true });

function repo() {
  const owner = process.env.GITHUB_OWNER;
  const name = process.env.GITHUB_REPO;
  const token = process.env.GITHUB_TOKEN;
  if (!token || !owner || !name) {
    throw new Error("Set GITHUB_TOKEN, GITHUB_OWNER, and GITHUB_REPO in .env");
  }
  return { owner, name, token };
}

async function github(urlPath, method, body) {
  const { token } = repo();
  const response = await fetch("https://api.github.com" + urlPath, {
    method: method,
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "github-push-mcp",
    },
    body: JSON.stringify(body),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.message);
  }
  return data;
}

function contentsUrl(path) {
  const { owner, name } = repo();
  return `/repos/${owner}/${name}/contents/${encodeURI(path || "")}`;
}

function textResult(data) {
  return { content: [{ type: "text", text: JSON.stringify(data) }] };
}

function errorResult(error) {
  return { isError: true, content: [{ type: "text", text: error.message }] };
}

const server = new McpServer({ name: "github-push", version: "1.0.0" });

server.registerTool(
  "list_files",
  {
    description: "List files and folders in the repo. Omit path for the root.",
    inputSchema: { path: z.string().optional() },
  },
  async ({ path }) => {
    try {
      const data = await github(contentsUrl(path), "GET");
      if (!Array.isArray(data)) {
        throw new Error(`${path} is a file. Use read_file.`);
      }
      const items = data.map((item) => ({ path: item.path, type: item.type }));
      return textResult(items);
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "read_file",
  {
    description: "Read one file from the repo. Returns the text.",
    inputSchema: { path: z.string() },
  },
  async ({ path }) => {
    try {
      const data = await github(contentsUrl(path), "GET");
      if (Array.isArray(data)) {
        throw new Error(`${path} is a folder. Use list_files.`);
      }
      const content = Buffer.from(data.content, "base64").toString("utf8");
      return textResult({ path: data.path, content });
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "push_files",
  {
    description:
      "Create or update files. Use a path like notes/hello.md to make a folder. One commit per file.",
    inputSchema: {
      message: z.string().optional(),
      files: z.array(z.object({ path: z.string(), content: z.string() })),
    },
  },
  async ({ message, files }) => {
    try {
      const pushed = [];
      for (const file of files) {
        const url = contentsUrl(file.path);

        // GitHub needs the existing file's sha to update it
        let sha;
        try {
          const existing = await github(url, "GET");
          sha = existing.sha;
        } catch (error) {
          // 404 means it's a new file
        }

        const saved = await github(url, "PUT", {
          message: message || `update ${file.path}`,
          content: Buffer.from(file.content).toString("base64"),
          sha: sha,
        });
        pushed.push({ path: file.path, url: saved.content.html_url });
      }
      return textResult({ pushed });
    } catch (error) {
      return errorResult(error);
    }
  },
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("github-push ready");
