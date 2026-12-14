# Order and Refund Resolution Agent

A small customer-support agent built with LangGraph.
It reads a refund request, looks up the order, decides if a refund is allowed, asks a human
to approve big refunds, issues the refund, and writes a reply to the customer.

## Run it

```bash
npm install
npm start
```

Try these messages:

| `I want a refund for order A1001` | $49, inside 30 days: refunded automatically |
| `Please refund A1002` | $249: the graph **pauses** and asks you to approve (type `yes` or `no`) |
| `Refund A1003` | Delivered 60 days ago: denied |
| `Refund A1004` | Already refunded: denied |
| `Refund A9999` | Order not found |

The orders are fake and live in `src/data.js`. They reset every time you restart.

## How it works

```
START -> understand -> lookupOrder -> decide -+-> issueRefund ------------+-> writeReply -> END
                                              |                           |
                                              +-> humanApproval --(yes)---+
                                                        |
                                                        +--(no)-----------> writeReply
```

(If the order id is missing or the order is not found, the graph jumps straight to `writeReply`.)

## LangGraph Concepts Used

All concepts are implemented in `src/graph.js`, unless otherwise specified.

| **Concept**                           | **Implementation / Location**                                                       |
| :------------------------------------ | :---------------------------------------------------------------------------------- |
| State with a typed schema             | `StateSchema` at the top of `src/graph.js`                                          |
| Reducer (append instead of overwrite) | The `log` field                                                                     |
| Nodes                                 | `understand`, `lookupOrder`, `decide`, `humanApproval`, `issueRefund`, `writeReply` |
| Normal edges                          | `addEdge(...)`                                                                      |
| Conditional edges (routing)           | `afterUnderstand`, `afterLookup`, `afterDecide`                                     |
| Tools                                 | `src/tools.js`, called from the nodes                                               |
| Checkpointer and threads              | `MemorySaver` and `thread_id` in `src/main.js`                                      |
| Human-in-the-loop                     | `interrupt()` in `humanApproval`, resumed with `Command({ resume })`                |
| Routing from inside a node            | `Command({ goto, update })`                                                         |
| Retries                               | `retryPolicy` on nodes that can fail                                                |
| Streaming                             | `graph.stream(..., { streamMode: "updates" })` in `src/main.js`                     |

## Files

```
src/main.js    command line chat, streaming, and the approval prompt
src/graph.js   the LangGraph workflow
src/llm.js     the only file that talks to Groq
src/tools.js   lookup and refund functions
src/data.js    fake orders
```
