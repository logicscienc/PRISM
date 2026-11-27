// STEP 1 of RAG: GET THE DATA
// Download the code files of a repository from GitHub.

const CODE_EXTENSIONS = [
  ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx",
  ".py", ".java", ".go", ".rb", ".php", ".cs",
  ".c", ".h", ".cpp", ".rs", ".kt", ".swift", ".sql",
];

const SKIPPED_DIRECTORIES = [
  "node_modules/", "dist/", "build/", ".next/", "coverage/",
  "vendor/", ".git/", "generated/", "__pycache__/",
];

// Limits keep the cost and the time under control.
const MAX_FILES = 300;
const MAX_FILE_BYTES = 100_000;
const CONCURRENCY = 8; // how many files we download at the same time

function githubHeaders(accessToken) {
  return {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
  };
}

async function githubGet(url, accessToken) {
  const response = await fetch(url, { headers: githubHeaders(accessToken) });

  if (!response.ok) {
    throw new Error(`GitHub request failed (${response.status}): ${url}`);
  }

  return response.json();
}

function isIndexable(entry) {
  if (entry.type !== "blob") return false; // only files, not folders
  if (entry.size > MAX_FILE_BYTES) return false;

  const path = entry.path.toLowerCase();

  if (!CODE_EXTENSIONS.some((ext) => path.endsWith(ext))) return false;
  if (path.endsWith(".min.js")) return false;

  // skip folders like node_modules at any depth, e.g. "server/node_modules/..."
  if (SKIPPED_DIRECTORIES.some((dir) => path.startsWith(dir) || path.includes(`/${dir}`))) {
    return false;
  }

  return true;
}

// Minified or generated files have extremely long lines and are useless for search.
function looksMinified(text) {
  return text.split("\n").some((line) => line.length > 1000);
}

// Runs fn on every item, but only `limit` at a time.
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));

  return results;
}

export async function fetchRepoCodeFiles({ owner, repo, accessToken }) {
  const base = `https://api.github.com/repos/${owner}/${repo}`;

  // 1. Which branch and which commit are we indexing?
  const repository = await githubGet(base, accessToken);
  const commit = await githubGet(`${base}/commits/${repository.default_branch}`, accessToken);

  // 2. The list of ALL files in the repo at that commit.
  const tree = await githubGet(`${base}/git/trees/${commit.sha}?recursive=1`, accessToken);

  const candidates = tree.tree.filter(isIndexable);
  const selected = candidates.slice(0, MAX_FILES);

  // 3. Download the content of each file.
  const downloaded = await mapWithConcurrency(selected, CONCURRENCY, async (entry) => {
    try {
      const blob = await githubGet(`${base}/git/blobs/${entry.sha}`, accessToken);

      if (blob.encoding !== "base64") return null;

      const content = Buffer.from(blob.content, "base64").toString("utf-8");

      if (content.includes("\u0000") || looksMinified(content)) return null;

      return { path: entry.path, content };
    } catch (error) {
      console.error("Could not download file:", entry.path, error.message);
      return null; // one broken file should not stop the whole indexing
    }
  });

  return {
    commitSha: commit.sha,
    branch: repository.default_branch,
    files: downloaded.filter(Boolean),
    filesSkipped: candidates.length - selected.length,
    treeTruncated: Boolean(tree.truncated),
  };
}