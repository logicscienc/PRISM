import { annotatePatch } from "./annotatePatch.js";

const MAX_RANGE = 6;

// A fix must be small and fit the lines it replaces, or "Copy fix" would break the user's code.
function isSafeFix(code, startLine, endLine) {
  if (!code) return false;
  if (/^\s*import\s/m.test(code)) return false;

  const fixLines = code.split("\n").length;
  const rangeLines = endLine - startLine + 1;

  return fixLines <= rangeLines * 3 + 4;
}

export function validateFindings(findings, files) {
  const valid = new Map(files.map((f) => [f.filename, annotatePatch(f.patch ?? "").validLines]));

  return findings
    .filter((f) => valid.has(f.file))
    .map((f) => {
      const set = valid.get(f.file);
      const ok = f.startLine && set.has(f.startLine) && (!f.endLine || set.has(f.endLine));

      if (!ok) return { ...f, startLine: null, endLine: null };

      const tooWide = !f.endLine || f.endLine < f.startLine || f.endLine - f.startLine > MAX_RANGE;
      const endLine = tooWide ? f.startLine : f.endLine;
      const keepFix = !tooWide && isSafeFix(f.suggestedCode, f.startLine, endLine);

      return { ...f, endLine, suggestedCode: keepFix ? f.suggestedCode : null };
    });
}