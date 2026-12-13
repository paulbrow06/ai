import {
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  createIssue,
  getPullRequest,
  getPullRequestBrief,
  getReadme,
  getRepo,
  searchIssues,
  searchPullRequests,
  searchRepositories,
} from "./github.js";
import { summarizeWithGroq } from "./groq.js";
import { logToClient } from "./log.js";

const query = z.string().min(1).max(256).describe("GitHub search query");
const limit = z.number().int().min(1).max(10).default(5);
const owner = z.string().describe("Repository owner, for example octocat");
const repo = z.string().describe("Repository name, for example Hello-World");

function ok(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function fail(message) {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

function textFromSampling(result) {
  const content = result.content;
  if (Array.isArray(content)) {
    return content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n");
  }
  if (content && content.type === "text") return content.text;
  return JSON.stringify(content);
}

// mode is "stdio" or "http". Sampling and roots need a live back-channel, which stdio has.
export function createGithubServer(mode) {
  const server = new McpServer(
    { name: "github-assistant", version: "1.0.0" },
    {
      capabilities: { logging: {} },
      instructions:
        "Search GitHub with the tools. Read github://repo/{owner}/{repo} for repo facts. " +
        "summarize_pull_request uses the host model when sampling is available, otherwise Groq. " +
        "create_issue writes to GitHub and requires confirm=true.",
    },
  );

  const readOnly = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  };

  async function run(extra, label, fn) {
    await logToClient(server, "info", label, extra.sessionId);
    try {
      return ok(await fn());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await logToClient(
        server,
        "error",
        `${label} failed: ${message}`,
        extra.sessionId,
      );
      return fail(message);
    }
  }

  // --- Tools (the model calls these) ---

  server.registerTool(
    "search_repositories",
    {
      title: "Search repositories",
      description: "Search public GitHub repositories. Read-only.",
      inputSchema: { query, limit },
      outputSchema: {
        total: z.number(),
        items: z.array(
          z.object({
            fullName: z.string(),
            description: z.string(),
            stars: z.number(),
            url: z.string(),
          }),
        ),
      },
      annotations: readOnly,
    },
    (args, extra) =>
      run(extra, `search repos: ${args.query}`, () =>
        searchRepositories(args.query, args.limit),
      ),
  );

  server.registerTool(
    "search_issues",
    {
      title: "Search issues",
      description:
        "Search GitHub issues. Adds is:issue if you did not. Read-only.",
      inputSchema: { query, limit },
      outputSchema: {
        total: z.number(),
        items: z.array(
          z.object({
            number: z.number(),
            title: z.string(),
            state: z.string(),
            url: z.string(),
          }),
        ),
      },
      annotations: readOnly,
    },
    (args, extra) =>
      run(extra, `search issues: ${args.query}`, () =>
        searchIssues(args.query, args.limit),
      ),
  );

  server.registerTool(
    "search_pull_requests",
    {
      title: "Search pull requests",
      description:
        "Search GitHub pull requests. Adds is:pr if you did not. Read-only.",
      inputSchema: { query, limit },
      outputSchema: {
        total: z.number(),
        items: z.array(
          z.object({
            number: z.number(),
            title: z.string(),
            state: z.string(),
            url: z.string(),
          }),
        ),
      },
      annotations: readOnly,
    },
    (args, extra) =>
      run(extra, `search prs: ${args.query}`, () =>
        searchPullRequests(args.query, args.limit),
      ),
  );

  server.registerTool(
    "get_pull_request",
    {
      title: "Get pull request",
      description:
        "Read one pull request: title, body, and changed file names. Read-only.",
      inputSchema: { owner, repo, number: z.number().int().positive() },
      outputSchema: {
        number: z.number(),
        title: z.string(),
        state: z.string(),
        author: z.string(),
        body: z.string(),
        files: z.array(z.string()),
        url: z.string(),
      },
      annotations: readOnly,
    },
    (args, extra) =>
      run(extra, `get pr ${args.owner}/${args.repo}#${args.number}`, () =>
        getPullRequest(args.owner, args.repo, args.number),
      ),
  );

  server.registerTool(
    "summarize_pull_request",
    {
      title: "Summarize pull request",
      description:
        "Summarize one pull request. engine=auto uses MCP sampling when the client supports it, otherwise Groq. engine=groq always calls Groq. engine=sampling always asks the host model.",
      inputSchema: {
        owner,
        repo,
        number: z.number().int().positive(),
        engine: z.enum(["auto", "groq", "sampling"]).default("auto"),
      },
      outputSchema: {
        title: z.string(),
        url: z.string(),
        engine: z.enum(["groq", "sampling"]),
        summary: z.string(),
      },
      annotations: readOnly,
    },
    (args, extra) =>
      run(
        extra,
        `summarize ${args.owner}/${args.repo}#${args.number}`,
        async () => {
          const brief = await getPullRequestBrief(
            args.owner,
            args.repo,
            args.number,
          );
          const prompt = `Summarize this pull request for a reviewer:\n\n${brief}`;
          const clientCanSample = Boolean(
            server.server.getClientCapabilities()?.sampling,
          );
          const useSampling =
            args.engine === "sampling" ||
            (args.engine === "auto" && clientCanSample && mode === "stdio");

          if (args.engine === "sampling" && mode === "http") {
            throw new Error(
              "Sampling needs stdio. Stateless HTTP has no channel back to the host model. Use engine=groq, or run npm start.",
            );
          }
          if (useSampling && !clientCanSample) {
            throw new Error(
              "This client did not advertise the sampling capability.",
            );
          }

          if (useSampling) {
            const result = await server.server.createMessage({
              messages: [
                { role: "user", content: { type: "text", text: prompt } },
              ],
              maxTokens: 400,
            });
            return {
              title: brief.split("\n")[0].replace(/^PR:\s*/, ""),
              url: (brief.match(/URL:\s*(\S+)/) || [])[1] || "",
              engine: "sampling",
              summary: textFromSampling(result),
            };
          }

          const summary = await summarizeWithGroq(prompt);
          return {
            title: brief.split("\n")[0].replace(/^PR:\s*/, ""),
            url: (brief.match(/URL:\s*(\S+)/) || [])[1] || "",
            engine: "groq",
            summary,
          };
        },
      ),
  );

  server.registerTool(
    "create_issue",
    {
      title: "Create issue",
      description:
        "Open a GitHub issue. This writes to GitHub. You must pass confirm=true. Needs GITHUB_TOKEN.",
      inputSchema: {
        owner,
        repo,
        title: z.string().min(1).max(120),
        body: z.string().min(1).max(5000),
        confirm: z
          .literal(true)
          .describe("Must be true. Refuses to create an issue otherwise."),
      },
      outputSchema: {
        number: z.number(),
        url: z.string(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    (args, extra) =>
      run(extra, `create issue on ${args.owner}/${args.repo}`, () =>
        createIssue(args.owner, args.repo, args.title, args.body),
      ),
  );

  server.registerTool(
    "show_roots",
    {
      title: "Show roots",
      description:
        "Ask the host which roots it shared. Roots are folders or URIs the client allows this server to know about.",
      inputSchema: {},
      outputSchema: {
        roots: z.array(z.object({ uri: z.string(), name: z.string() })),
      },
      annotations: readOnly,
    },
    (_args, extra) =>
      run(extra, "list roots", async () => {
        if (mode === "http") {
          throw new Error(
            "Roots are a server-to-client request. Stateless HTTP cannot ask the host. Run over stdio (npm start or npm run demo).",
          );
        }
        if (!server.server.getClientCapabilities()?.roots) {
          throw new Error(
            "This client did not advertise the roots capability.",
          );
        }
        const result = await server.server.listRoots();
        return {
          roots: (result.roots || []).map((root) => ({
            uri: root.uri,
            name: root.name || "",
          })),
        };
      }),
  );

  // --- Resources (data the host can read and attach) ---

  server.registerResource(
    "guide",
    "github-assistant://guide",
    {
      title: "How this server works",
      description: "Short map of tools, resources, and prompts.",
      mimeType: "text/markdown",
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: [
            "# GitHub assistant",
            "",
            "Tools search GitHub, read a pull request, summarize it, or create an issue.",
            "Resources: `github://repo/{owner}/{repo}` and `github://repo/{owner}/{repo}/readme`.",
            "Prompts: `review_pr`, `triage_issue`, `explain_repo`.",
            "",
            "Summaries use MCP sampling when the host allows it. Otherwise they use Groq.",
          ].join("\n"),
        },
      ],
    }),
  );

  server.registerResource(
    "repo",
    new ResourceTemplate("github://repo/{owner}/{repo}", {
      list: async () => ({
        resources: [
          {
            uri: "github://repo/octocat/Hello-World",
            name: "octocat/Hello-World",
            mimeType: "application/json",
          },
        ],
      }),
    }),
    {
      title: "Repository",
      description: "JSON facts for one GitHub repository.",
      mimeType: "application/json",
    },
    async (uri, { owner: ownerName, repo: repoName }) => {
      const data = await getRepo(ownerName, repoName);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    },
  );

  server.registerResource(
    "readme",
    new ResourceTemplate("github://repo/{owner}/{repo}/readme", {
      list: undefined,
    }),
    {
      title: "README",
      description: "README text for one GitHub repository.",
      mimeType: "text/markdown",
    },
    async (uri, { owner: ownerName, repo: repoName }) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: await getReadme(ownerName, repoName),
        },
      ],
    }),
  );

  // --- Prompts (reusable message templates) ---

  server.registerPrompt(
    "review_pr",
    {
      title: "Review a pull request",
      description:
        "Ask the model to review one pull request with the GitHub tools.",
      argsSchema: {
        owner,
        repo,
        number: z.string().describe("Pull request number"),
      },
    },
    ({ owner: ownerName, repo: repoName, number }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Review ${ownerName}/${repoName}#${number}.`,
              "Call get_pull_request first.",
              "Then call summarize_pull_request.",
              "End with: what changed, risk, and whether you would merge.",
              "Do not call create_issue unless I ask.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "triage_issue",
    {
      title: "Triage an issue",
      description: "Ask the model to triage one issue.",
      argsSchema: { owner, repo, number: z.string() },
    },
    ({ owner: ownerName, repo: repoName, number }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Triage issue ${ownerName}/${repoName}#${number}.`,
              `Search with search_issues query "repo:${ownerName}/${repoName} ${number}".`,
              "Say if it looks like a bug, a question, or a feature, and the next step.",
            ].join("\n"),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    "explain_repo",
    {
      title: "Explain a repository",
      description:
        "Ask the model to explain a repository from its resource and README.",
      argsSchema: { owner, repo },
    },
    ({ owner: ownerName, repo: repoName }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Explain ${ownerName}/${repoName} in a few sentences.`,
              `Read the resource github://repo/${ownerName}/${repoName} and its readme resource.`,
            ].join("\n"),
          },
        },
      ],
    }),
  );

  return server;
}
