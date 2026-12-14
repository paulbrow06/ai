import "dotenv/config";
import readline from "readline";
import { z } from "zod";
import { ChatGroq } from "@langchain/groq";
import {
  ChatPromptTemplate,
  MessagesPlaceholder,
} from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { InMemoryChatMessageHistory } from "@langchain/core/chat_history";
import { RunnableWithMessageHistory } from "@langchain/core/runnables";
import { createEmployeeRetriever } from "./rag.js";
import { headcountByDeptTool, updateEmployeeDeptTool } from "./tools.js";

const llm = new ChatGroq({ model: "openai/gpt-oss-20b", temperature: 0.2 });

let retriever = await createEmployeeRetriever();

const llmWithTools = llm.bindTools([
  headcountByDeptTool,
  updateEmployeeDeptTool,
]);

const filterSchema = z.object({
  department: z.string().optional(),
  location: z.string().optional(),
});

const extractor = llm.withStructuredOutput(filterSchema, {
  method: "jsonMode",
});

const prompt = ChatPromptTemplate.fromMessages([
  [
    "system",
    "Answer using employee records:\n{context}\nFilters: {filters}\nReply in short plain lines only. No tables, bold, bullets, or emojis.",
  ],
  new MessagesPlaceholder("history"),
  ["human", "{input}"],
]);

const chain = prompt.pipe(llm).pipe(new StringOutputParser());

const history = new InMemoryChatMessageHistory();

const memoryChain = new RunnableWithMessageHistory({
  runnable: chain,
  getMessageHistory: async () => history,
  inputMessagesKey: "input",
  historyMessagesKey: "history",
});

async function runTurn(input) {
  let filters = {};
  try {
    filters = await extractor.invoke(
      `Extract optional "department" and "location" as JSON from: "${input}". Return {} if none.`,
    );
  } catch (err) {
    console.error("Filter note:", err.message);
  }

  let toolInfo = "";
  try {
    const pastMessages = await history.getMessages();
    const toolRes = await llmWithTools.invoke(
      [...pastMessages, ["human", input]],
      {
        tool_choice: "auto",
      },
    );

    for (const call of toolRes.tool_calls || []) {
      if (call.name === "headcount_by_dept") {
        const result = await headcountByDeptTool.invoke(call.args);
        toolInfo += "\n" + result;
      }
      if (call.name === "update_employee_dept") {
        const result = await updateEmployeeDeptTool.invoke(call.args);
        toolInfo += "\n" + result;
        retriever = await createEmployeeRetriever();
      }
    }
  } catch (err) {
    console.error("Tool note:", err.message);
  }

  const docs = await retriever.invoke(input);
  const context = docs.map((d) => d.pageContent).join("\n");

  return memoryChain.invoke(
    { input: input + toolInfo, context, filters: JSON.stringify(filters) },
    { configurable: { sessionId: "emp-chat" } },
  );
}

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function ask() {
  rl.question("You: ", async (q) => {
    const text = q.trim();
    if (!text) return ask();
    if (text.toLowerCase() === "exit") return rl.close();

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
