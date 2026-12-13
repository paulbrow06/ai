import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "test", version: "1.0.0" });
await client.connect(
  new StdioClientTransport({
    command: "node",
    args: ["src/server.js"], // <- your actual path
    env: process.env,
  }),
);

console.log(await client.listTools());

// Push Files: Literally
// console.log(
//   await client.callTool({
//     name: "push_files",
//     arguments: {
//       message: "test push",
//       files: [{ path: "notes/hello.md", content: "hi" }],
//     },
//   }),
// );

// Read Files:
console.log(
  await client.callTool({
    name: "read_file",
    arguments: {
      path: "notes/hello.md",
    },
  }),
);

await client.close();
