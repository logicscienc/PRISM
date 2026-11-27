// STEP 2 of RAG: CHUNKING
// Cut a file into small overlapping pieces, so each piece can be searched on its own.

const CHUNK_LINES = 40; // how many lines in one chunk
const OVERLAP = 5; // the last 5 lines of a chunk are repeated at the start of the next one
const MAX_CHARS = 6000; // safety limit so one chunk never gets too big for the embedding model
const MIN_CHARS = 40; // ignore chunks that are almost empty

export function chunkFile(content, filePath) {
  const lines = content.split("\n");
  const step = CHUNK_LINES - OVERLAP;
  const chunks = [];

  for (let start = 0; start < lines.length; start += step) {
    const slice = lines.slice(start, start + CHUNK_LINES);
    const text = slice.join("\n").slice(0, MAX_CHARS);

    if (text.trim().length >= MIN_CHARS) {
      chunks.push({
        filePath,
        startLine: start + 1, // line numbers start at 1, like in the diff
        endLine: start + slice.length,
        content: text,
      });
    }

    // the window already reached the end of the file, so stop
    if (start + CHUNK_LINES >= lines.length) break;
  }

  return chunks;
}