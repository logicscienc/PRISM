// GitHub returns changed files in pages (30 by default, 100 at most).
// This function keeps asking for the next page until there are no more files.

const PER_PAGE = 100;

export async function fetchAllPullRequestFiles({ owner, repo, prNumber, accessToken, maxPages = 10 }) {
  const files = [];

  for (let page = 1; page <= maxPages; page++) {
    const response = await fetch(
      `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}/files?per_page=${PER_PAGE}&page=${page}`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
        },
      }
    );

    if (!response.ok) {
      throw new Error(`Failed to fetch the changed files (${response.status}).`);
    }

    const batch = await response.json();

    if (!Array.isArray(batch)) {
      throw new Error("Invalid pull request files response from GitHub.");
    }

    files.push(...batch);

    if (batch.length < PER_PAGE) break; // a short page means this was the last one
  }

  return files;
}