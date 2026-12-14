import readline from "node:readline/promises";
import { Command } from "@langchain/langgraph";
import { graph } from "./graph.js";

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

let caseNumber = 0;

// Run the graph (or resume it) and print each step as it finishes.
// Returns the interrupt message if the graph paused, otherwise null.
async function run(input, config) {
  const stream = await graph.stream(input, {
    ...config,
    streamMode: "updates",
  });

  for await (const chunk of stream) {
    if (chunk.__interrupt__) {
      return chunk.__interrupt__[0].value;
    }
    const nodeName = Object.keys(chunk)[0];
    console.log("  ✓ " + nodeName);
  }
  return null;
}

async function handleRequest(text) {
  caseNumber++;
  // Each customer case gets its own thread id, so its saved state stays separate.
  const config = { configurable: { thread_id: "case-" + caseNumber } };

  let pause = await run({ request: text }, config);

  // If the graph paused, ask the human, then resume with their answer.
  while (pause) {
    console.log("\n⏸  Needs approval: " + pause.question);
    console.log("   Item: " + pause.item + " | Reason: " + pause.reason);
    const answer = await rl.question("   Approve? (yes/no): ");
    pause = await run(
      new Command({ resume: answer.trim().toLowerCase() }),
      config,
    );
  }

  const finalState = await graph.getState(config);
  console.log("\nReply to customer:\n" + finalState.values.reply);
  console.log("\nLog:\n - " + finalState.values.log.join("\n - ") + "\n");
}

console.log(
  "Refund agent ready. Try: I want a refund for order A1002. (type 'exit' to quit)\n",
);

while (true) {
  const text = await rl.question("Customer: ");
  if (text.trim().toLowerCase() === "exit") break;
  if (!text.trim()) continue;

  try {
    await handleRequest(text);
  } catch (error) {
    console.log("Something went wrong: " + error.message + "\n");
  }
}

rl.close();
