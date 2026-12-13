# Github Push, Read and List MCP

## Create .env:

Choose a repo and its Github personal access token and fill the env variables with an LLM API key

GITHUB_TOKEN=
GITHUB_OWNER=
GITHUB_REPO=
GROQ_API_KEY=

## Commands to start the project

```bash
npm server
```

## All MCP Tools Usage on MCP Inspector:

```bash
npx @modelcontextprotocol/inspector node src/server.js
```

1.  list_files -> Leave the box empty, or paste { "path": "" } in json section
2.  read_file -> Simply write the file name, or paste { "path": "README.md" } in json section
3.  push_files -> This makes a real commit:
    Go Ahead Interviewer literally try and add a folder and files in it.

```json
{
  "message": "add a test note",
  "files": [
    {
      "path": "interviewed/intervew-test.md",
      "content": "congrats you just passed the interview"
    }
  ]
}
```

4. Go back to list_files tool function and check if it is working.
   JSON section:
   { "path": "interviewed" }
   { "path": "interviewed/intervew-test.md" }

## Manually Client Calling all tools:

```bash
npm run client
```

## Even better Ask an LLM:

```bash
npm run host
```

To utilize each tool call ask a question:

### 1. list_files

Ask LLM: hey can you list the files in the repo

### 2. read_file

Ask LLM: hey can you read the files in the notes/hello.md and summarize it

### 3. push_files

Ask LLM: hey can you create notes/todo.md with three bullet points
