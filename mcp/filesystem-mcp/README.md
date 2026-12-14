# Smart File System MCP

Read, write, search, and summarize files in one folder.

## Create .env

```bash
.env
```

```bash
FS_ROOT=./sandbox
GROQ_API_KEY=
```

`GROQ_API_KEY` is only for `summarize_file` in server.js and `npm run host` host.js file.

## Commands

```bash
npm install
npm run server
```

## MCP Inspector

```bash
npx @modelcontextprotocol/inspector node src/server.js
```

1. `list_files` - `{ "path": "notes" }`
2. `read_file` - `{ "path": "notes/hello.txt" }`
3. `search_files` - `{ "query": "sandbox" }`
4. `write_file` - overwrites a file. Look at the tool annotations: this one is destructive.

```json
{ "path": "notes/hello.txt", "content": "hello from the inspector\n" }
```

5. `summarize_file` — needs `GROQ_API_KEY`.

```json
{ "path": "notes/todo.txt" }
```

Resources tab: each file is `file:///notes/hello.txt`. Subscribe to that URI, then run `write_file` on the same path. The server sends `notifications/resources/updated`.

## Client, no inspector

```bash
npm run client
```

Lists, reads, searches, rejects `../package.json`, subscribes, then writes. You should see `resource updated file:///notes/hello.txt`.

## Ask an LLM

```bash
npm run host
```

Try: list the notes folder, then summarize notes/todo.txt. Type `exit` to stop.
