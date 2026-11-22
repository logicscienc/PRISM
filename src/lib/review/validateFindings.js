import { annotatePatch } from "./annotatePatch.js";

const MAX_RANGE = 6;

export function validateFindings(findings, files) {
  const valid = new Map(files.map((f) => [f.filename, annotatePatch(f.patch ?? "").validLines]));

  return findings
    .filter((f) => valid.has(f.file))
    .map((f) => {
      const set = valid.get(f.file);
      const ok = f.startLine && set.has(f.startLine) && (!f.endLine || set.has(f.endLine));

      if (!ok) return { ...f, startLine: null, endLine: null };

      const tooWide = !f.endLine || f.endLine < f.startLine || f.endLine - f.startLine > MAX_RANGE;
      return { ...f, endLine: tooWide ? f.startLine : f.endLine };
    });
}