// Deterministic score: calculated from the findings, never guessed by the AI.
const PENALTY = { CRITICAL: 20, HIGH: 12, MEDIUM: 5, LOW: 2 };

export function calculateScore(findings) {
  const penalty = findings.reduce((sum, f) => sum + (PENALTY[f.severity] ?? 0), 0);
  return Math.max(0, 100 - penalty);
}