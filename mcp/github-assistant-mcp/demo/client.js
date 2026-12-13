// A tiny host. It speaks MCP over stdio, answers roots/list, and answers sampling/createMessage.
// A real host (Cursor, Claude Desktop) does the same job with a real model.

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  CreateMessageRequestSchema,
  ListRootsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { rootDir } from "../src/env.js";

const client = new Client(
  { name: "demo-host", version: "1.0.0" },
  { capabilities: { sampling: {}, roots: { listChanged: false } } }
);

client.setRequestHandler(ListRootsRequestSchema, async () => ({
  roots: [{ uri: "file:///home/demo/projects", name: "demo-root" }],
}));

client.setRequestHandler(CreateMessageRequestSchema, async (request) => {
  const first = request.params.messages[0]?.content;
  const preview = first && first.type === "text" ? first.text.slice(0, 80) : "";
  return {
    model: "demo-host-stub",
    role: "assistant",
    content: {
      type: "text",
      text: `Demo host received the sampling request. First words: ${preview}`,
    },
  };
});

function textOf(result) {
  const block = result.content?.find((item) => item.type === "text");
  return block ? block.text : JSON.stringify(result);
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["src/index.js"],
  cwd: rootDir,
  env: Object.fromEntries(
    Object.entries(process.env).filter((entry) => typeof entry[1] === "string")
  ),
});

await client.connect(transport);

const tools = await client.listTools();
console.log("\n== tools/list ==");
for (const tool of tools.tools) {
  const hint = tool.annotations?.readOnlyHint ? "read-only" : "writes";
  console.log(`- ${tool.name} (${hint})`);
}

const resources = await client.listResources();
console.log("\n== resources/list ==");
for (const resource of resources.resources) console.log(`- ${resource.uri}`);

const templates = await client.listResourceTemplates();
console.log("\n== resources/templates/list ==");
for (const template of templates.resourceTemplates) {
  console.log(`- ${template.uriTemplate}`);
}

const prompts = await client.listPrompts();
console.log("\n== prompts/list ==");
for (const prompt of prompts.prompts) console.log(`- ${prompt.name}`);

console.log("\n== tools/call show_roots ==");
console.log(textOf(await client.callTool({ name: "show_roots", arguments: {} })));

console.log("\n== tools/call search_repositories ==");
console.log(
  textOf(
    await client.callTool({
      name: "search_repositories",
      arguments: { query: "hello-world in:name user:octocat", limit: 2 },
    })
  )
);

console.log("\n== resources/read github://repo/octocat/Hello-World ==");
const repo = await client.readResource({ uri: "github://repo/octocat/Hello-World" });
console.log(repo.contents[0].text);

console.log("\n== prompts/get review_pr ==");
const prompt = await client.getPrompt({
  name: "review_pr",
  arguments: { owner: "octocat", repo: "Hello-World", number: "1" },
});
console.log(prompt.messages[0].content.text);

console.log("\n== tools/call search_pull_requests ==");
const pullSearch = await client.callTool({
  name: "search_pull_requests",
  arguments: { query: "repo:octocat/Spoon-Knife", limit: 1 },
});
console.log(textOf(pullSearch));

const found = pullSearch.structuredContent?.items?.[0];
console.log("\n== tools/call summarize_pull_request engine=sampling ==");
if (!found) {
  console.log("No pull request came back, so sampling was not called.");
} else {
  console.log(
    textOf(
      await client.callTool({
        name: "summarize_pull_request",
        arguments: {
          owner: "octocat",
          repo: "Spoon-Knife",
          number: found.number,
          engine: "sampling",
        },
      })
    )
  );
}

await client.close();
process.exit(0);
