# GitHub Assistant MCP

A small Node.js MCP server. It searches GitHub, reads a pull request, summarizes it with Groq (or the host model), and can open an issue.

Nothing here is a framework. Each file does one job.

## Who is who

| Piece | In this project | Job |
| --- | --- | --- |
| Host | Cursor, Claude Desktop, or `demo/client.js` | Owns the chat. Spawns the server or connects to it. |
| Client | The MCP client inside the host | Sends JSON-RPC requests. |
| Server | `src/index.js` | Tools, resources, and prompts. |

The model does not talk to GitHub. It calls tools. The server talks to GitHub.

## Concepts in the code

| Concept | Where |
| --- | --- |
| Tools | `search_repositories`, `search_issues`, `search_pull_requests`, `get_pull_request`, `summarize_pull_request`, `create_issue`, `show_roots` |
| Resources | `github-assistant://guide`, `github://repo/{owner}/{repo}`, `github://repo/{owner}/{repo}/readme` |
| Prompts | `review_pr`, `triage_issue`, `explain_repo` |
| JSON-RPC | `demo/raw-jsonrpc.js` prints the raw lines |
| stdio | `npm start` (stdout is the protocol, logs go to stderr) |
| Streamable HTTP | `npm run start:http` → `POST /mcp` |
| Tool discovery | `tools/list` (see `npm run demo`) |
| Tool execution | `tools/call` |
| Structured output | every tool returns `structuredContent` checked against `outputSchema` |
| Annotations | `readOnlyHint` on reads. `create_issue` is not read-only and requires `confirm: true` |
| Errors | tool handlers return `isError: true` with a short message. Bad arguments never reach the handler |
| Logging | stderr, plus MCP `notifications/message` when the client sets a log level |
| Auth | `GITHUB_TOKEN` for GitHub. `MCP_AUTH_TOKEN` bearer check on HTTP. Host header must be localhost |
| Sampling | `summarize_pull_request` with `engine: "sampling"` asks the host model (`server.server.createMessage`) |
| Roots | `show_roots` asks the host which roots it shared (`server.server.listRoots`) |

Sampling and roots need stdio. Stateless HTTP answers one POST and has no way to ask the host back.

## Files

```
src/index.js     start stdio or HTTP
src/server.js    tools, resources, prompts
src/github.js    GitHub REST calls
src/groq.js      Groq SDK summary
src/env.js       reads .env
src/log.js       stderr logger
demo/client.js   tiny host that uses the official MCP client
demo/raw-jsonrpc.js
```

## Commands

```bash
cd github-assistant-mcp
npm install
cp .env.example .env
```

Edit `.env`.

- `GROQ_API_KEY` — create one at https://console.groq.com/keys
- `GITHUB_TOKEN` — optional for public search. Required for `create_issue`
- `MCP_AUTH_TOKEN` — required only for HTTP mode. Replace `change-me`

```bash
# Protocol demo over stdio.
# Lists tools, reads a repo, asks the host for roots, then summarizes one PR via sampling.
npm run demo

# Print the raw JSON-RPC messages on the wire
npm run demo:raw

# Server for Cursor / Claude Desktop. Stays open. Logs on stderr.
npm start

# Streamable HTTP on 127.0.0.1:3000
npm run start:http
```

HTTP check (server must already be running):

```bash
curl -s http://127.0.0.1:3000/mcp \
  -H "content-type: application/json" \
  -H "accept: application/json, text/event-stream" \
  -H "authorization: Bearer change-me" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
```

`npm run demo` is a fake host. When the server asks for sampling, `demo/client.js` answers with a stub sentence so you can see the round trip without a Groq key. Cursor or Claude Desktop would answer with their own model. `engine: "groq"` always uses `src/groq.js` instead.

Inspector UI:

```bash
npx @modelcontextprotocol/inspector node src/index.js
```

## Cursor

`~/.cursor/mcp.json` (use your real path):

```json
{
  "mcpServers": {
    "github-assistant": {
      "command": "node",
      "args": ["/absolute/path/github-assistant-mcp/src/index.js"],
      "env": {
        "GROQ_API_KEY": "gsk_...",
        "GITHUB_TOKEN": "ghp_..."
      }
    }
  }
}
```

The process also reads `.env` next to `package.json`, so the `env` block is optional if that file is filled in.

HTTP instead of stdio:

```json
{
  "mcpServers": {
    "github-assistant": {
      "url": "http://127.0.0.1:3000/mcp",
      "headers": { "Authorization": "Bearer your-mcp-auth-token" }
    }
  }
}
```

Start that one with `npm run start:http` first.

## Groq

`src/groq.js` uses the `groq-sdk` package. It does not use the OpenAI SDK.

`summarize_pull_request` arguments:

- `engine: "auto"` — sampling on stdio when the host supports it, otherwise Groq
- `engine: "groq"` — always Groq (`GROQ_API_KEY`)
- `engine: "sampling"` — always the host model

Default model is `llama-3.3-70b-versatile`. Change `GROQ_MODEL` if your account uses a different id.

## What create_issue will not do

It refuses unless the tool call includes `"confirm": true`. That is on purpose, so a model cannot open an issue by accident. It also refuses when `GITHUB_TOKEN` is empty.
