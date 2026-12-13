// Thin GitHub REST wrapper. One fetch per call.

const NAME = /^[A-Za-z0-9_.-]+$/;

function assertName(label, value) {
  if (typeof value !== "string" || !NAME.test(value)) {
    throw new Error(
      `${label} must be letters, numbers, dot, dash or underscore`,
    );
  }
}

function token() {
  return process.env.GITHUB_TOKEN || "";
}

async function github(path, { method = "GET", body, accept } = {}) {
  const headers = {
    Accept: accept || "application/vnd.github+json",
    "User-Agent": "github-assistant-mcp",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token()) headers.Authorization = `Bearer ${token()}`;
  if (body) headers["Content-Type"] = "application/json";

  const response = await fetch(`https://api.github.com${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const message =
      data && typeof data === "object" && data.message
        ? data.message
        : response.statusText;
    throw new Error(`GitHub ${response.status}: ${message}`);
  }
  return data;
}

function clip(value, max) {
  const text = value || "";
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…(truncated)`;
}

export async function searchRepositories(query, limit) {
  const data = await github(
    `/search/repositories?q=${encodeURIComponent(query)}&per_page=${limit}`,
  );
  return {
    total: data.total_count ?? 0,
    items: (data.items || []).map((repo) => ({
      fullName: repo.full_name,
      description: repo.description || "",
      stars: repo.stargazers_count ?? 0,
      url: repo.html_url,
    })),
  };
}

export async function searchIssues(query, limit) {
  const q = query.includes("is:issue") ? query : `${query} is:issue`;
  const data = await github(
    `/search/issues?q=${encodeURIComponent(q)}&per_page=${limit}`,
  );
  return {
    total: data.total_count ?? 0,
    items: (data.items || []).map((issue) => ({
      number: issue.number,
      title: issue.title,
      state: issue.state,
      url: issue.html_url,
    })),
  };
}

export async function searchPullRequests(query, limit) {
  const q = query.includes("is:pr") ? query : `${query} is:pr`;
  const data = await github(
    `/search/issues?q=${encodeURIComponent(q)}&per_page=${limit}`,
  );
  return {
    total: data.total_count ?? 0,
    items: (data.items || []).map((pr) => ({
      number: pr.number,
      title: pr.title,
      state: pr.state,
      url: pr.html_url,
    })),
  };
}

export async function getRepo(owner, repo) {
  assertName("owner", owner);
  assertName("repo", repo);
  const data = await github(`/repos/${owner}/${repo}`);
  return {
    fullName: data.full_name,
    description: data.description || "",
    stars: data.stargazers_count ?? 0,
    defaultBranch: data.default_branch,
    url: data.html_url,
  };
}

export async function getReadme(owner, repo) {
  assertName("owner", owner);
  assertName("repo", repo);
  const text = await github(`/repos/${owner}/${repo}/readme`, {
    accept: "application/vnd.github.raw",
  });
  return clip(typeof text === "string" ? text : JSON.stringify(text), 8000);
}

export async function getPullRequest(owner, repo, number) {
  assertName("owner", owner);
  assertName("repo", repo);
  const pull = await github(`/repos/${owner}/${repo}/pulls/${number}`);
  const files = await github(
    `/repos/${owner}/${repo}/pulls/${number}/files?per_page=20`,
  );
  return {
    number: pull.number,
    title: pull.title,
    state: pull.state,
    author: pull.user?.login || "",
    body: clip(pull.body || "", 2000),
    files: (files || []).map((file) => file.filename),
    url: pull.html_url,
  };
}

// Short excerpts for the summarizer. Not the whole diff.
export async function getPullRequestBrief(owner, repo, number) {
  assertName("owner", owner);
  assertName("repo", repo);
  const pull = await github(`/repos/${owner}/${repo}/pulls/${number}`);
  const files = await github(
    `/repos/${owner}/${repo}/pulls/${number}/files?per_page=5`,
  );
  const fileNotes = (files || []).map((file) => {
    const patch = clip(file.patch || "", 400);
    return `${file.filename} (${file.status})\n${patch}`;
  });
  return [
    `PR: ${pull.title}`,
    `URL: ${pull.html_url}`,
    `Author: ${pull.user?.login || "unknown"}`,
    `State: ${pull.state}`,
    `Body:\n${clip(pull.body || "(no description)", 1500)}`,
    `Files:\n${fileNotes.join("\n\n") || "(no files)"}`,
  ].join("\n\n");
}

export async function createIssue(owner, repo, title, body) {
  assertName("owner", owner);
  assertName("repo", repo);
  if (!token()) {
    throw new Error("GITHUB_TOKEN is required to create an issue");
  }
  const data = await github(`/repos/${owner}/${repo}/issues`, {
    method: "POST",
    body: { title, body },
  });
  return { number: data.number, url: data.html_url };
}
