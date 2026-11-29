import crypto from "node:crypto";
import { requireUser } from "@/lib/auth";
import { getGithubAccessToken } from "@/lib/github-auth";
import { prisma } from "@/lib/prisma";
import { fetchRepoCodeFiles } from "@/lib/rag/githubFiles";
import { chunkFile } from "@/lib/rag/chunker";
import { embedTexts } from "@/lib/rag/embeddings";
import { checkIndexCooldown } from "@/lib/limits";

const MAX_CHUNKS = 1500; // cost guard
const INSERT_BATCH = 50; // rows per INSERT statement

// The whole indexing pipeline for ONE repository.
async function indexRepository({ userId, owner, repo, accessToken }) {
  const startedAt = Date.now();

  // 1. Fetch the code files from GitHub
  const { commitSha, branch, files, filesSkipped, treeTruncated } = await fetchRepoCodeFiles({
    owner,
    repo,
    accessToken,
  });

  console.log("INDEXING: files fetched:", files.length, "on", branch, commitSha.slice(0, 7));

  // 2. Chunk every file
  const allChunks = files.flatMap((file) => chunkFile(file.content, file.path));
  const chunks = allChunks.slice(0, MAX_CHUNKS);

  if (chunks.length === 0) {
    throw new Error("No indexable code files found in this repository.");
  }

  console.log("INDEXING: chunks created:", chunks.length);

  // 3. Embed every chunk. We add the file path on top, so the vector also knows where the code lives.
  const vectors = await embedTexts(chunks.map((chunk) => `File: ${chunk.filePath}\n${chunk.content}`));

  console.log("INDEXING: embeddings created:", vectors.length);

  // 4. Save. We delete the old index only now, after embedding worked,
  //    so a failed run never leaves the repository without an index.
  await prisma.codeChunk.deleteMany({ where: { userId, owner, repo } });

  for (let i = 0; i < chunks.length; i += INSERT_BATCH) {
    const batch = chunks.slice(i, i + INSERT_BATCH);
    const params = [];

    const rows = batch.map((chunk, j) => {
      const first = j * 10;

      params.push(
        crypto.randomUUID(), // Prisma's cuid() is made by the Prisma client, so raw SQL must supply an id
        userId,
        owner,
        repo,
        commitSha,
        chunk.filePath,
        chunk.startLine,
        chunk.endLine,
        chunk.content,
        `[${vectors[i + j].join(",")}]` // pgvector reads vectors as text like "[0.1,0.2,...]"
      );

      // ($1, $2, ... $10::vector). The values travel as parameters, never inside the SQL text.
      return `($${first + 1}, $${first + 2}, $${first + 3}, $${first + 4}, $${first + 5}, $${first + 6}, $${first + 7}, $${first + 8}, $${first + 9}, $${first + 10}::vector)`;
    });

    // Raw SQL, because Prisma cannot write a vector column with its normal methods.
    await prisma.$executeRawUnsafe(
      `INSERT INTO "CodeChunk"
        ("id", "userId", "owner", "repo", "commitSha", "filePath", "startLine", "endLine", "content", "embedding")
       VALUES ${rows.join(", ")}`,
      ...params
    );
  }

  console.log("INDEXING: chunks saved:", chunks.length);

  return {
    commitSha,
    branch,
    filesIndexed: files.length,
    filesSkipped,
    chunksIndexed: chunks.length,
    chunksDropped: allChunks.length - chunks.length,
    treeTruncated,
    durationMs: Date.now() - startedAt,
  };
}

// POST /api/repositories/[owner]/[repo]/index : build (or rebuild) the index
export async function startIndexing(request, context) {
  try {
    const user = await requireUser();

    const accessToken = await getGithubAccessToken(user.id);

    if (!accessToken) {
      throw new Error("GitHub connection is invalid. Please reconnect GitHub.");
    }

    const { owner, repo } = await context.params;

    if (!owner || !repo) {
      throw new Error("Repository owner or name is missing.");
    }

        const cooldown = await checkIndexCooldown(user.id, owner, repo);

    if (!cooldown.allowed) {
      return Response.json({ success: false, error: cooldown.message }, { status: 429 });
    }

    const summary = await indexRepository({ userId: user.id, owner, repo, accessToken });

    return Response.json({ success: true, data: summary });
  } catch (error) {
    console.error("INDEXING FAILED:", error);

    return Response.json(
      { success: false, error: error instanceof Error ? error.message : "Indexing failed." },
      { status: 500 }
    );
  }
}

// GET /api/repositories/[owner]/[repo]/index : is this repo indexed?
export async function getIndexStatus(request, context) {
  const user = await requireUser();
  const { owner, repo } = await context.params;

  const where = { userId: user.id, owner, repo };

  const [chunkCount, latest] = await Promise.all([
    prisma.codeChunk.count({ where }),
    prisma.codeChunk.findFirst({
      where,
      orderBy: { createdAt: "desc" },
      select: { commitSha: true, createdAt: true },
    }),
  ]);

  return Response.json({
    success: true,
    data: {
      indexed: chunkCount > 0,
      chunkCount,
      commitSha: latest?.commitSha ?? null,
      indexedAt: latest?.createdAt ?? null,
    },
  });
}