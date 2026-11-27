// STEP 3 of RAG: EMBEDDING
// Turn texts into vectors (lists of numbers that capture meaning).

import OpenAI from "openai";

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// 1536 numbers per text. This MUST match vector(1536) in the CodeChunk table.
export const EMBEDDING_MODEL = "text-embedding-3-small";

// Send many texts in one request, because it is faster and cheaper than one by one.
const BATCH_SIZE = 64;

export async function embedTexts(texts) {
  const vectors = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);

    const response = await openai.embeddings.create({
      model: EMBEDDING_MODEL,
      input: batch,
    });

    // keep the vectors in the same order as the texts we sent
    const ordered = [...response.data].sort((a, b) => a.index - b.index);

    for (const item of ordered) {
      vectors.push(item.embedding);
    }
  }

  return vectors;
}