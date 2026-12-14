import {
  StateGraph,
  StateSchema,
  ReducedValue,
  Command,
  MemorySaver,
  interrupt,
  START,
  END,
} from "@langchain/langgraph";
import { z } from "zod";
import { askJson, askText } from "./llm.js";
import { lookupOrderTool, issueRefundTool } from "./tools.js";

const APPROVAL_LIMIT = 100;

// ---------- 1. State ----------
// The state is the shared notebook every node reads from and writes to.
// "log" has a reducer, so each node ADDS to the list instead of replacing it.
const State = new StateSchema({
  request: z.string(),
  orderId: z.string().default(""),
  order: z.any().default(null),
  decision: z.string().default(""), // "refund" or "deny"
  reason: z.string().default(""),
  status: z.string().default(""), // how the case ended
  reply: z.string().default(""),
  log: new ReducedValue(
    z.array(z.string()).default(() => []),
    {
      reducer: (current, next) => current.concat(next),
    },
  ),
});

// ---------- 2. Nodes ----------
// A node is just a function: it gets the state and returns the fields it wants to update.

async function understand(state) {
  const result = await askJson(
    "Find the order id in the customer's message. Order ids look like A1001. " +
      "Reply with JSON only, like {'orderId': 'A1001'}. Use an empty string if there is none.",
    state.request,
  );
  if (!result.orderId) {
    return {
      status: "no_order_id",
      log: ["understand: no order id in the message"],
    };
  }
  return {
    orderId: result.orderId,
    log: ["understand: found order id " + result.orderId],
  };
}

function lookupOrder(state) {
  const order = lookupOrderTool(state.orderId);
  if (!order) {
    return { status: "order_not_found", log: ["lookupOrder: order not found"] };
  }
  return { order, log: ["lookupOrder: found " + order.item] };
}

async function decide(state) {
  const result = await askJson(
    "You decide refund requests. Policy: refunds are allowed within 30 days of delivery, " +
      "and an order that is already refunded cannot be refunded again. " +
      'Reply with JSON only, like {"decision": "refund", "reason": "short reason"}. ' +
      'The decision must be either "refund" or "deny".',
    `Order: ${JSON.stringify(state.order)}\nCustomer message: ${state.request}`,
  );
  return {
    decision: result.decision,
    reason: result.reason,
    log: ["decide: " + result.decision],
  };
}

// Big refunds need a person to say yes. interrupt() pauses the whole graph here.
// When we resume, this function runs again from the top, and interrupt()
// returns the human's answer instead of pausing. So keep side effects AFTER it.
function humanApproval(state) {
  const answer = interrupt({
    question: `Approve a $${state.order.price} refund for order ${state.orderId}?`,
    item: state.order.item,
    reason: state.reason,
  });

  if (answer === "yes") {
    return new Command({
      goto: "issueRefund",
      update: { log: ["humanApproval: approved"] },
    });
  }
  return new Command({
    goto: "writeReply",
    update: { status: "rejected_by_human", log: ["humanApproval: rejected"] },
  });
}

function issueRefund(state) {
  const refundId = issueRefundTool(state.orderId);
  return { status: "refunded", log: ["issueRefund: created " + refundId] };
}

async function writeReply(state) {
  // If we never set a status, the decision was "deny".
  const status = state.status || "denied";
  const facts = `Status: ${status}. Order: ${JSON.stringify(state.order)}. Reason: ${state.reason}.`;
  const text = await askText(
    "You are a friendly support agent. Write a short reply (1-2 sentences) to the customer " +
      "based on these facts. If the status is order_not_found or no_order_id, ask them for a valid order id.",
    `Customer message: ${state.request}\n${facts}`,
  );
  return { reply: text, log: ["writeReply: reply written"] };
}

// ---------- 3. Routing functions (used by conditional edges) ----------
// Each one looks at the state and returns the name of the next node.

function afterUnderstand(state) {
  return state.orderId ? "lookupOrder" : "writeReply";
}

function afterLookup(state) {
  return state.order ? "decide" : "writeReply";
}

function afterDecide(state) {
  if (state.decision !== "refund") return "writeReply";
  if (state.order.price > APPROVAL_LIMIT) return "humanApproval";
  return "issueRefund";
}

// ---------- 4. Build the graph ----------
// retryPolicy: if a node throws (for example a network error), try it again up to 3 times.

const retry = { retryPolicy: { maxAttempts: 3 } };

const builder = new StateGraph(State)
  .addNode("understand", understand, retry)
  .addNode("lookupOrder", lookupOrder)
  .addNode("decide", decide, retry)
  .addNode("humanApproval", humanApproval, {
    ends: ["issueRefund", "writeReply"],
  })
  .addNode("issueRefund", issueRefund, retry)
  .addNode("writeReply", writeReply, retry)
  .addEdge(START, "understand")
  .addConditionalEdges("understand", afterUnderstand, [
    "lookupOrder",
    "writeReply",
  ])
  .addConditionalEdges("lookupOrder", afterLookup, ["decide", "writeReply"])
  .addConditionalEdges("decide", afterDecide, [
    "writeReply",
    "humanApproval",
    "issueRefund",
  ])
  .addEdge("issueRefund", "writeReply")
  .addEdge("writeReply", END);

// The checkpointer saves the state after every step, which is what lets
// the graph pause for a human and continue later. MemorySaver keeps it in RAM.
export const graph = builder.compile({ checkpointer: new MemorySaver() });

// The LangGraph workflow for the Order and Refund Resolution Agent.
//
//   START -> understand -> lookupOrder -> decide -> (issueRefund | humanApproval) -> writeReply -> END
//
// Refunds over APPROVAL_LIMIT dollars pause the graph and wait for a human.
