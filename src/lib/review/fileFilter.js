// Decides which changed files are worth sending to the AI.
// For every file we skip, we also keep the REASON, so the user can see why.

const SKIPPED_EXTENSIONS = [
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg",
  ".mp4", ".mov", ".mp3", ".wav", ".pdf", ".zip", ".tar", ".gz",
  ".exe", ".dll", ".woff", ".woff2", ".ttf", ".eot", ".map",
];

// Compared with the file NAME only, so "client/package-lock.json" is skipped too.
const SKIPPED_FILENAMES = [
  "package-lock.json", "pnpm-lock.yaml", "bun.lock", "bun.lockb", "yarn.lock",
  "composer.lock", "Cargo.lock", "Gemfile.lock", "poetry.lock", "go.sum",
];

const SKIPPED_DIRECTORIES = [
  "dist/", "build/", "coverage/", ".next/", "out/",
  "node_modules/", "vendor/", ".git/", "generated/", "__pycache__/",
];

function baseName(path) {
  return path.split("/").pop();
}

// Matches "dist/..." and also "client/dist/..." at any depth.
function isInSkippedDirectory(path) {
  return SKIPPED_DIRECTORIES.some((dir) => path.startsWith(dir) || path.includes(`/${dir}`));
}

export function classifyFiles(files) {
  const reviewable = [];
  const skipped = [];

  for (const file of files) {
    const name = file.filename;
    const lower = name.toLowerCase();
    let reason = null;

    if (file.status === "removed") reason = "file was deleted";
    else if (SKIPPED_EXTENSIONS.some((ext) => lower.endsWith(ext))) reason = "image, media or binary file";
    else if (SKIPPED_FILENAMES.includes(baseName(name))) reason = "lockfile";
    else if (isInSkippedDirectory(name)) reason = "build output or dependency folder";
    else if (lower.endsWith(".min.js") || lower.endsWith(".min.css")) reason = "minified file";
    else if (!file.patch) reason = "no diff available (binary file or very large change)";

    if (reason) skipped.push({ filename: name, reason });
    else reviewable.push(file);
  }

  return { reviewable, skipped };
}

// Kept so older imports of this function keep working.
export function filterReviewableFiles(files) {
  return classifyFiles(files).reviewable;
}