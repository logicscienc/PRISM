// A size budget for ONE review, so a huge pull request cannot create a huge prompt.
// Roughly: 4 characters = 1 token, so 60,000 characters is about 15,000 tokens of diff.

export const LIMITS = {
  MAX_FILES: 25,
  MAX_PATCH_CHARS_PER_FILE: 12_000,
  MAX_TOTAL_PATCH_CHARS: 60_000,
};

// Docs and config rarely hide bugs, so they go to the back of the line.
const LOW_PRIORITY = [".md", ".txt", ".json", ".yml", ".yaml", ".toml"];

function isLowPriority(filename) {
  const lower = filename.toLowerCase();
  return LOW_PRIORITY.some((ext) => lower.endsWith(ext));
}

// Cut a diff at the end of a line, so we never leave half a line.
function truncatePatch(patch, maxChars) {
  const cut = patch.lastIndexOf("\n", maxChars);
  return patch.slice(0, cut > 0 ? cut : maxChars);
}

export function selectFilesWithinBudget(files) {
  // Most important first: code before docs/config, then the biggest changes.
  const ordered = [...files].sort(
    (a, b) =>
      Number(isLowPriority(a.filename)) - Number(isLowPriority(b.filename)) ||
      (b.changes ?? 0) - (a.changes ?? 0)
  );

  const selected = [];
  const skipped = [];
  const truncated = [];
  let used = 0;

  for (const file of ordered) {
    if (selected.length >= LIMITS.MAX_FILES) {
      skipped.push({ filename: file.filename, reason: `over the limit of ${LIMITS.MAX_FILES} files per review` });
      continue;
    }

    let patch = file.patch;
    let wasTruncated = false;

    if (patch.length > LIMITS.MAX_PATCH_CHARS_PER_FILE) {
      patch = truncatePatch(patch, LIMITS.MAX_PATCH_CHARS_PER_FILE);
      wasTruncated = true;
    }

    if (used + patch.length > LIMITS.MAX_TOTAL_PATCH_CHARS) {
      skipped.push({ filename: file.filename, reason: "over the size limit for one review" });
      continue;
    }

    used += patch.length;
    if (wasTruncated) truncated.push(file.filename);

    selected.push({ ...file, patch, patchTruncated: wasTruncated });
  }

  return { selected, skipped, truncated };
}