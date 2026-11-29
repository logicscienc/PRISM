import { prisma } from "../lib/prisma.js";
import { ReviewStatus } from "../generated/prisma/enums.ts";
import { classifyFiles } from "../lib/review/fileFilter.js";
import { selectFilesWithinBudget } from "../lib/review/budget.js";
import { fetchAllPullRequestFiles } from "../lib/review/pullRequestFiles.js";
import { buildReviewPrompt } from "../lib/review/promptBuilder.js";
import { generateReview } from "../lib/ai/reviewClient.js";
import { getGithubAccessToken } from "../lib/github-auth.js";
import { validateFindings } from "../lib/review/validateFindings.js";
import { calculateScore } from "../lib/review/score.js";
import { retrieveRelatedCode } from "../lib/rag/retrieve.js";

const GITHUB_HEADERS = (accessToken) => ({
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/vnd.github+json",
});

export async function processReview(reviewId) {
    console.log("PROCESS REVIEW STARTED:", reviewId);

    // Fetch the review from the database.
    const review = await prisma.review.findUnique({
        where: { id: reviewId },
    });

    // processReview runs in the background (not awaited), so we log and return
    // here instead of throwing. A throw would become an unhandled rejection.
    if (!review) {
        console.error("Review not found:", reviewId);
        return;
    }

    const startedAt = new Date();

    await prisma.review.update({
        where: { id: reviewId },
        data: {
            status: ReviewStatus.PROCESSING,
            startedAt,
        },
    });

    console.log("REVIEW STATUS SET TO PROCESSING:", reviewId);

    try {
        // Fetch the user who started the review.
        const user = await prisma.user.findUnique({
            where: { id: review.userId },
        });

        if (!user) {
            throw new Error("User not found.");
        }

        // Get the decrypted and validated GitHub access token through the helper,
        // so this controller never handles the encrypted token directly.
        const accessToken = await getGithubAccessToken(user.id);

        if (!accessToken) {
            throw new Error("GitHub access token is invalid or unavailable.");
        }

        // 1. Fetch the pull request.
        const pullRequestResponse = await fetch(
            `https://api.github.com/repos/${review.owner}/${review.repo}/pulls/${review.prNumber}`,
            {
                method: "GET",
                headers: GITHUB_HEADERS(accessToken),
            }
        );

        if (!pullRequestResponse.ok) {
            const errorBody = await pullRequestResponse.text();

            console.error("GitHub PR fetch failed:");
            console.error("Status:", pullRequestResponse.status);
            console.error("Response:", errorBody);

            throw new Error(
                `Failed to fetch GitHub pull request: ${pullRequestResponse.status}`
            );
        }

        const pullRequest = await pullRequestResponse.json();

        if (!pullRequest || typeof pullRequest !== "object") {
            throw new Error("Invalid pull request response from GitHub.");
        }

        console.log("GITHUB PR FETCHED:", {
            number: pullRequest.number,
            title: pullRequest.title,
        });

        // The context the AI needs to understand what the PR is trying to do.
        const reviewContext = {
            title: pullRequest.title,
            description: pullRequest.body ?? "",
            author: pullRequest.user.login,
        };

        // 2. Fetch ALL changed files (GitHub sends them in pages).
        const pullRequestFiles = await fetchAllPullRequestFiles({
            owner: review.owner,
            repo: review.repo,
            prNumber: review.prNumber,
            accessToken,
        });

        console.log("GITHUB PR FILES FETCHED:", pullRequestFiles.length, "of", pullRequest.changed_files);

        // 3. Drop files that are not worth reviewing, and remember WHY.
        const { reviewable, skipped: filteredOut } = classifyFiles(pullRequestFiles);

        // 4. Keep the most important files that fit in the size budget.
        const { selected, skipped: overBudget, truncated } = selectFilesWithinBudget(reviewable);

        console.log("REVIEWABLE FILES:", reviewable.length, "| IN THIS REVIEW:", selected.length);

        const transformedFiles = selected.map((file) => ({
            filename: file.filename,
            status: file.status,
            additions: file.additions,
            deletions: file.deletions,
            changes: file.changes,
            patch: file.patch,
            patchTruncated: file.patchTruncated,
        }));

        // Nothing to review: fail clearly instead of asking the AI to invent issues.
        if (transformedFiles.length === 0) {
            throw new Error(
                "None of the changed files can be reviewed (they are lockfiles, images, build output or have no diff)."
            );
        }

        // What this review covered. Shown in the review panel ("Reviewed 25 of 40 files").
        const coverage = {
            total: Math.max(pullRequest.changed_files ?? 0, pullRequestFiles.length),
            reviewed: transformedFiles.length,
            skipped: [...filteredOut, ...overBudget].slice(0, 100),
            truncated,
        };

        // Find related code in the indexed repository. If it fails or the repo isn't indexed,
        // the review still runs, just without the extra context.
        let relatedCode = [];

        try {
            relatedCode = await retrieveRelatedCode({
                userId: user.id,
                owner: review.owner,
                repo: review.repo,
                files: transformedFiles,
            });
        } catch (error) {
            console.error("RAG retrieval failed, continuing without context:", error);
        }

        const prompt = buildReviewPrompt(reviewContext, transformedFiles, relatedCode);
        console.log("PROMPT BUILT:", prompt.length);

        const aiResponse = await generateReview(prompt, review.aiModel);

        // 5. Check the AI's line numbers and fixes against the real diff.
        aiResponse.findings = validateFindings(aiResponse.findings, transformedFiles);

        // The score is calculated by code from the findings, never guessed by the AI.
        aiResponse.score = calculateScore(aiResponse.findings);

        console.log("AI REVIEW GENERATED:", {
            score: aiResponse.score,
            findings: aiResponse.findings.length,
        });

        // 6. Save the overall review result.
        console.log("SAVING AI REVIEW RESULT...");

        const reviewResult = await prisma.reviewResult.create({
            data: {
                reviewId: review.id,
                score: aiResponse.score,
                summary: aiResponse.summary,
                security: aiResponse.security,
                performance: aiResponse.performance,
                codeQuality: aiResponse.codeQuality,
                edgeCases: aiResponse.edgeCases,
                bestPractices: aiResponse.bestPractices,
                rawResponse: JSON.stringify(aiResponse),
                context: relatedCode.map((c) => ({
                    filePath: c.filePath,
                    startLine: c.startLine,
                    endLine: c.endLine,
                    similarity: Number(c.similarity.toFixed(2)),
                })),
                coverage,
            },
        });

        console.log("REVIEW RESULT SAVED:", reviewResult.id);

        // 7. Save the individual findings.
        await prisma.reviewFinding.createMany({
            data: aiResponse.findings.map((finding) => ({
                reviewResultId: reviewResult.id,
                severity: finding.severity,
                file: finding.file,
                startLine: finding.startLine,
                endLine: finding.endLine,
                title: finding.title,
                category: finding.category,
                message: finding.message,
                suggestedCode: finding.suggestedCode,
            })),
        });

        console.log("REVIEW FINDINGS SAVED:", aiResponse.findings.length);

        // 8. Mark the review as completed, and remember which commit was reviewed.
        const completedAt = new Date();
        const durationMs = completedAt.getTime() - startedAt.getTime();

        await prisma.review.update({
            where: { id: reviewId },
            data: {
                status: ReviewStatus.COMPLETED,
                completedAt,
                durationMs,
                headSha: pullRequest.head.sha,
            },
        });

        console.log("REVIEW COMPLETED:", { reviewId, durationMs });
    } catch (error) {
        console.error("Error occurred while processing review:", error);

        const completedAt = new Date();
        const durationMs = completedAt.getTime() - startedAt.getTime();

        // Save the failure. No `throw` afterwards: this function is not awaited,
        // so a rethrown error would crash the server as an unhandled rejection.
        try {
            await prisma.review.update({
                where: { id: reviewId },
                data: {
                    status: ReviewStatus.FAILED,
                    errorMessage:
                        error instanceof Error
                            ? error.message
                            : "Unknown error occurred.",
                    completedAt,
                    durationMs,
                },
            });
        } catch (updateError) {
            console.error("Failed to save FAILED status:", updateError);
        }
    }
}




