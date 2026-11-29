// STEP 4 of RAG: RETRIEVAL
// Given the changed files of a PR, find the most related code in the rest of the repository.

import { prisma } from "../prisma.js";
import { embedTexts } from "./embeddings.js";

const MAX_QUERY_FILES = 4; // use at most this many changed files as search queries
const PER_FILE_RESULTS = 4; // chunks to fetch for each query
const FINAL_LIMIT = 6; // chunks we finally give to the AI (keeps the prompt small and cheap)
const MIN_SIMILARITY = 0.5; // ignore chunks that are barely related (1 = identical, 0 = unrelated)

// The search question = the lines the developer ADDED in this file.
function buildQueryText(file) {
  const added = (file.patch ?? "")
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1))
    .join("\n");

  const body = added.trim() ? added : file.patch ?? "";

  return `File: ${file.filename}\n${body}`.slice(0, 4000);
}

export async function retrieveRelatedCode({ userId, owner, repo, files }) {
  const queryFiles = files.filter((file) => file.patch).slice(0, MAX_QUERY_FILES);

  if (queryFiles.length === 0) return [];

  // 1. Turn each changed file into a vector. We use the SAME model as the indexing step.
  const queryVectors = await embedTexts(queryFiles.map(buildQueryText));

  // The chunks in the index come from the main branch, so chunks of the changed files
  // themselves are the old version of what the diff already shows. We skip them.
  const changedPaths = files.map((file) => file.filename);

  const best = new Map(); // keep the best score for each chunk

  for (const vector of queryVectors) {
    const rows = await prisma.$queryRawUnsafe(
      `SELECT "filePath", "startLine", "endLine", "content",
              1 - ("embedding" <=> $1::vector) AS "similarity"
         FROM "CodeChunk"
        WHERE "userId" = $2
          AND "owner" = $3
          AND "repo" = $4
          AND "filePath" <> ALL($5::text[])
        ORDER BY "embedding" <=> $1::vector
        LIMIT $6`,
      `[${vector.join(",")}]`, // pgvector reads vectors as text like "[0.1,0.2,...]"
      userId,
      owner,
      repo,
      changedPaths,
      PER_FILE_RESULTS
    );

    for (const row of rows) {
      const key = `${row.filePath}:${row.startLine}`;
      const similarity = Number(row.similarity);
      const existing = best.get(key);

      if (!existing || similarity > existing.similarity) {
        best.set(key, { ...row, similarity });
      }
    }
  }

  // 2. Keep only the best few that are related enough.
  const results = [...best.values()]
    .filter((chunk) => chunk.similarity >= MIN_SIMILARITY)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, FINAL_LIMIT);

  // Log the scores, so you can see what the search found and tune MIN_SIMILARITY later.
  console.log(
    "RAG: retrieved",
    results.map((c) => `${c.filePath}:${c.startLine}-${c.endLine} (${c.similarity.toFixed(2)})`)
  );

  return results;
}