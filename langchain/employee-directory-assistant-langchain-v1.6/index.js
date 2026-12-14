import "dotenv/config";
import readline from "readline";
import { createAgent, SystemMessage, HumanMessage } from "langchain";
import { MemorySaver } from "@langchain/langgraph";
import { ChatGroq } from "@langchain/groq";
import { createEmployeeRetriever } from "./rag.js";
import { headcountByDeptTool, updateEmployeeDeptTool } from "./tools.js";

const checkpointer = new MemorySaver();

let retriever = await createEmployeeRetriever();

const model = new ChatGroq({
  model: "openai/gpt-oss-20b",
  temperature: 0.2,
});

function buildSystemPrompt(context) {
  return new SystemMessage(
    [
      "Answer using employee records:",
      context,
      "Use tools when asked for department headcount or updating an employee's department.",
      "Reply in short plain lines only. No Markdown tables, no bold, no bullet symbols, and no emojis.",
    ].join("\n"),
  );
}

function createDirectoryAgent(systemPrompt) {
  return createAgent({
    model,
    tools: [headcountByDeptTool, updateEmployeeDeptTool],
    systemPrompt,
    checkpointer,
  });
}

let agent = createDirectoryAgent(buildSystemPrompt("No records loaded yet."));

async function runTurn(input) {
  const docs = await retriever.invoke(input);
  const context = docs.map((d) => d.pageContent).join("\n");

  // Rebuild agent with fresh RAG context; if a department update ran, refresh retriever
  agent = createDirectoryAgent(buildSystemPrompt(context));

  const result = await agent.invoke(
    { messages: [new HumanMessage(input)] },
    { configurable: { thread_id: "emp-chat" } },
  );

  // If an update tool was called during this turn, refresh the retriever for future turns
  const usedUpdateTool = result.messages.some(
    (m) => m.name === "update_employee_dept",
  );
  if (usedUpdateTool) {
    retriever = await createEmployeeRetriever();
  }

  const last = result.messages[result.messages.length - 1];
  return typeof last.content === "string" ? last.content : "";
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask() {
  rl.question("You: ", async (q) => {
    const text = q.trim();
    if (!text) return ask();
    if (text.toLowerCase() === "exit") {
      rl.close();
      return;
    }

    try {
      const answer = await runTurn(text);
      console.log("\nBot:", answer, "\n");
    } catch (err) {
      console.error("\nError:", err.message, "\n");
    }
    ask();
  });
}

ask();
