import { annotatePatch } from "./annotatePatch.js";
export function buildReviewPrompt(reviewContext, transformedFiles, relatedCode = []) {

    const { title, description, author } = reviewContext;

// It's used to convert the array of changed files into one clean piece of text that we can put inside the AI prompt. The AI doesn't need to receive this as a JavaScript array in our prompt. We want to create readable text. 
    const filesSection = transformedFiles
    // .map((file) this map means it go through every file in the array, one at a time, 
    .map((file) => {
        return `
File: ${file.filename}
Status: ${file.status}
Additions: ${file.additions}
Deletions: ${file.deletions}
Changes: ${file.changes}
${file.patchTruncated ? "Note: this diff is shortened because the file is large. Only the first part is shown.\n" : ""}
Patch:
${file.patch ? annotatePatch(file.patch).text : "No patch available."}
`;
    })
    .join("\n");

    const relatedSection = relatedCode.length
    ? relatedCode
          .map((c) => `File: ${c.filePath} (lines ${c.startLine}-${c.endLine})\n${c.content}`)
          .join("\n\n---\n\n")
    : null;

   const prompt = `
You are an expert software engineer performing a code review.

## Pull Request

Title: ${title}
Author: ${author}

Description:
${description}

## Changed Files

${filesSection}

${relatedSection ? `## Related Code From This Repository

This code is NOT part of the pull request. It is existing code from the repository, given only as context.
Use it to check how the changed code fits the rest of the project (real function names, signatures, patterns).
Never report findings on this code, and never use its line numbers.

${relatedSection}
` : ""}

## Review Instructions

Review the Pull Request carefully.

Look for:

- Bugs and incorrect logic
- Security vulnerabilities
- Performance problems
- Missing error handling
- Edge cases
- Potential race conditions
- Code quality issues
- Maintainability problems
- Incorrect API or database usage
- Best-practice violations

Focus on issues that could have a meaningful impact on the application.

Do not report minor formatting or stylistic preferences unless they affect correctness or maintainability.

## Output Rules

- Every code line in the patch starts with its line number, like "L14 |". Use ONLY these numbers for startLine and endLine.
- Never comment on removed lines (lines with no L-number).
- Before answering, go through every added line (marked "+") one by one and ask whether it has a problem.
- Report each distinct problem as its own finding, pinned to the narrowest lines where it occurs (usually 1-3 lines). Never use a whole function as the range.
- Merge findings only when they describe the exact same problem.
- For a problem that affects a whole function or route (for example missing error handling), pin the finding to the single line where that function starts, set suggestedCode to null, and describe the fix in the message.
- "suggestedCode" must be complete, valid code that replaces ONLY the lines from startLine to endLine and can be pasted as is. Never return a fragment (for example an opening "try {" without its catch) and never return only comments.
- If the fix is to delete lines, or needs changes outside startLine to endLine, set suggestedCode to null and explain the fix in the message.
- Use the same libraries, function names and patterns that appear in the Related Code. Never assume a database library or helper that is not shown there.
- If you find no real problems, return an empty findings array. Do not invent issues.
- Do not report refactoring or architecture suggestions (for example "move this logic to a controller") unless they cause a bug or a security problem.
- Severity rubric (apply it strictly):
  - CRITICAL: the code crashes, loses data, or exposes secrets in normal use.
  - HIGH: a likely bug or security problem under common conditions.
  - MEDIUM: an edge case, missing validation, or a clear performance problem.
  - LOW: a minor improvement that does not affect correctness.
- Report at most 6 findings, the most important first. Do not report suggestions that are only style or preference.
- Never state how many files, lines or findings there are in the summary. Describe the problems only.
`; 

return prompt;



}