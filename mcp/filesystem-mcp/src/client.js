import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";

const client = new Client({ name: "test", version: "1.0.0" });
await client.connect(
  new StdioClientTransport({
    command: "node",
    args: ["src/server.js"],
    env: process.env,
  }),
);

client.setNotificationHandler(ResourceUpdatedNotificationSchema, (note) => {
  console.log("resource updated", note.params.uri);
});

console.log(
  "tools",
  (await client.listTools()).tools.map((tool) => tool.name),
);

console.log(
  await client.callTool({
    name: "list_files",
    arguments: { path: "notes" },
  }),
);

console.log(
  await client.callTool({
    name: "read_file",
    arguments: { path: "notes/hello.txt" },
  }),
);

console.log(
  await client.callTool({
    name: "search_files",
    arguments: { query: "sandbox" },
  }),
);

// Error example if you try to access a resource outside the folder then it must fail
console.log(
  await client.callTool({
    name: "read_file",
    arguments: { path: "../package.json" },
  }),
);

await client.subscribeResource({ uri: "file:///notes/hello.txt" });

console.log(
  await client.callTool({
    name: "write_file",
    arguments: { path: "notes/hello.txt", content: "hello from the client\n" },
  }),
);

await client.close();
