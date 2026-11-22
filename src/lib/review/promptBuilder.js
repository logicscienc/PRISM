import { annotatePatch } from "./annotatePatch.js";
export function buildReviewPrompt(reviewContext, transformedFiles) {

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

Patch:
${file.patch ? annotatePatch(file.patch).text : "No patch available."}
`;
    })
    .join("\n");

   const prompt = `
You are an expert software engineer performing a code review.

## Pull Request

Title: ${title}
Author: ${author}

Description:
${description}

## Changed Files

${filesSection}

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
## Output Rules

- Every code line in the patch starts with its line number, like "L14 |". Use ONLY these numbers for startLine and endLine.
- Never comment on removed lines (lines with no L-number).
- Before answering, go through every added line (marked "+") one by one and ask whether it has a problem.
- Report each distinct problem as its own finding, pinned to the narrowest lines where it occurs (usually 1-3 lines). Never use a whole function as the range.
- Merge findings only when they describe the exact same problem.
- "suggestedCode" must replace ONLY the lines from startLine to endLine of that finding. Never rewrite the whole function or include fixes that belong to other findings.
- If you find no real problems, return an empty findings array. Do not invent issues.
- For a problem that affects a whole function or route (for example missing error handling), pin the finding to the single line where that function starts, and keep suggestedCode to the minimal change, such as a short try/catch skeleton.
`; 

return prompt;



}