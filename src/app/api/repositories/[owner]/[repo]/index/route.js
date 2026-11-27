import { startIndexing, getIndexStatus } from "@/controllers/indexing.controller";

// Indexing can take a while on bigger repos, so allow a longer run (used on Vercel).
export const maxDuration = 300;

export async function POST(request, context) {
  return startIndexing(request, context);
}

export async function GET(request, context) {
  return getIndexStatus(request, context);
}