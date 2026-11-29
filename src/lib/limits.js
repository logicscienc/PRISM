// Protects your OpenAI balance and GitHub quota: who may use PRISM, and how much.

import { prisma } from "./prisma.js";

// Change the limits from your .env file, without touching the code.
const DAILY_REVIEW_LIMIT = Number(process.env.DAILY_REVIEW_LIMIT ?? 5);
const INDEX_COOLDOWN_MINUTES = 5;
const ACTIVE_REVIEW_WINDOW_MINUTES = 10; // a "running" review older than this is treated as stuck

const minutesAgo = (minutes) => new Date(Date.now() - minutes * 60 * 1000);

// ALLOWED_GITHUB_LOGINS="logicscienc,friend1,friend2"
// If the variable is empty or missing, everyone is allowed (handy while developing).
export function isLoginAllowed(login) {
  const allowed = (process.env.ALLOWED_GITHUB_LOGINS ?? "")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter(Boolean);

  return allowed.length === 0 || allowed.includes(String(login).toLowerCase());
}

export async function checkReviewQuota(userId) {
  // 1. Only one review at a time per user.
  const running = await prisma.review.count({
    where: {
      userId,
      status: { in: ["QUEUED", "PROCESSING"] },
      createdAt: { gte: minutesAgo(ACTIVE_REVIEW_WINDOW_MINUTES) },
    },
  });

  if (running > 0) {
    return { allowed: false, message: "A review is already running. Wait for it to finish, then try again." };
  }

  // 2. A daily limit (a rolling 24 hours). Failed reviews do not count.
  const used = await prisma.review.count({
    where: {
      userId,
      status: { not: "FAILED" },
      createdAt: { gte: minutesAgo(24 * 60) },
    },
  });

  if (used >= DAILY_REVIEW_LIMIT) {
    return {
      allowed: false,
      message: `Daily limit reached: ${DAILY_REVIEW_LIMIT} reviews per 24 hours. Please try again later.`,
    };
  }

  return { allowed: true, used, limit: DAILY_REVIEW_LIMIT };
}

// Re-indexing the same repository over and over wastes GitHub requests and embeddings.
export async function checkIndexCooldown(userId, owner, repo) {
  const latest = await prisma.codeChunk.findFirst({
    where: { userId, owner, repo },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });

  if (latest && latest.createdAt > minutesAgo(INDEX_COOLDOWN_MINUTES)) {
    return {
      allowed: false,
      message: `This repository was indexed a moment ago. Wait ${INDEX_COOLDOWN_MINUTES} minutes before indexing it again.`,
    };
  }

  return { allowed: true };
}