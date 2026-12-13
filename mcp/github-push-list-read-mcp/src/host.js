import dotenv from "dotenv";
import Groq from "groq-sdk";
import readline from "node:readline/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

dotenv.config({ quiet: true });

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// connect to the MCP server
const client = new Client({ name: "host", version: "1.0.0" });
await client.connect(
  new StdioClientTransport({
    command: "node",
    args: ["src/server.js"],
    env: process.env,
  }),
);

// give the model our tools in the format Groq expects
const { tools } = await client.listTools();
const groqTools = tools.map((tool) => ({
  type: "function",
  function: {
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema,
  },
}));

const messages = [
  {
    role: "system",
    content:
      "You manage files in a GitHub repo using the tools provided. List or read files before changing anything.",
  },
];

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

while (true) {
  const question = await rl.question("you: ");
  if (question === "exit") break;
  messages.push({ role: "user", content: question });

  // keep going until the model stops asking for tools
  while (true) {
    const completion = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      messages: messages,
      tools: groqTools,
    });
    const reply = completion.choices[0].message;
    messages.push(reply);

    if (!reply.tool_calls) {
      console.log("ai: " + reply.content);
      break;
    }

    for (const call of reply.tool_calls) {
      console.log("calling " + call.function.name);
      const result = await client.callTool({
        name: call.function.name,
        arguments: JSON.parse(call.function.arguments),
      });
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result.content[0].text,
      });
    }
  }
}

await client.close();
rl.close();

const models = await groq.models.list();
console.log(models.data.map((m) => m.id));
