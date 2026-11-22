import { requireUser } from "@/lib/auth";
import { getGithubAccessToken } from "@/lib/github-auth";
import { prisma } from "@/lib/prisma";

// getPullRequests() : Returns the list of pull requests for a repository,
// each one with the score of its latest completed PRISM review (if any).

// We use request here because this is a controller that handles an HTTP request.
export async function getPullRequests(request, context) {
    // Every GitHub API call requires an authenticated user.
    const user = await requireUser();

    const accessToken = await getGithubAccessToken(user.id);

    if (!accessToken) {
        throw new Error("GitHub connection is invalid. Please reconnect GitHub.");
    }

    const { owner, repo } = await context.params;

    if (!owner || !repo) {
        throw new Error("Repository owner or name is missing.");
    }

    const pullRequestsResponse = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/pulls?page=1&per_page=20`,
        {
            method: "GET",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: "application/json",
            },
        }
    );

    if (!pullRequestsResponse.ok) {
        throw new Error("Failed to fetch GitHub pull requests.");
    }

    const pullRequests = await pullRequestsResponse.json();

    if (!Array.isArray(pullRequests)) {
        throw new Error("Invalid pull requests response from GitHub.");
    }

    // GitHub does not know about PRISM reviews, so we look them up in our own database.
    // One query for all PR numbers in this list, newest review first.
    const reviews = await prisma.review.findMany({
        where: {
            userId: user.id,
            owner,
            repo,
            prNumber: { in: pullRequests.map((pr) => pr.number) },
            status: "COMPLETED",
            reviewResult: { isNot: null },
        },
        orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }],
        select: {
            prNumber: true,
            reviewResult: { select: { score: true } },
        },
    });

    // Keep only the newest completed review for each PR number.
    const latestReviewByPr = new Map();

    for (const review of reviews) {
        if (!latestReviewByPr.has(review.prNumber)) {
            latestReviewByPr.set(review.prNumber, review);
        }
    }

    // GitHub returns 100+ fields per pull request. PRISM only returns what the frontend needs.
    const transformedPullRequests = pullRequests.map((pr) => {
        const latest = latestReviewByPr.get(pr.number);

        return {
            id: pr.id,
            number: pr.number,
            title: pr.title,
            author: pr.user.login,
            state: pr.state,
            createdAt: pr.created_at,
            htmlUrl: pr.html_url,
            headBranch: pr.head.ref,
            baseBranch: pr.base.ref,

            // Used by the PR list for the score badge and the Reviewed / Average score tiles.
            latestReview: latest
                ? { score: latest.reviewResult.score, status: "COMPLETED" }
                : null,
        };
    });

    return Response.json({
        success: true,
        data: transformedPullRequests,
    });
}

// getPullRequest() : Returns one specific pull request.
export async function getPullRequest(request, context) {
    const user = await requireUser();

    const accessToken = await getGithubAccessToken(user.id);

    if (!accessToken) {
        throw new Error("GitHub connection is invalid. Please reconnect GitHub.");
    }

    const { owner, repo, pullNumber } = await context.params;

    if (!owner || !repo || !pullNumber) {
        throw new Error("Repository owner, name or pull number is missing.");
    }

    const pullRequestResponse = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/pulls/${pullNumber}`,
        {
            method: "GET",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: "application/json",
            },
        }
    );

    if (!pullRequestResponse.ok) {
        throw new Error("Failed to fetch GitHub pull request.");
    }

    const pullRequest = await pullRequestResponse.json();

    if (!pullRequest || typeof pullRequest !== "object") {
        throw new Error("Invalid pull request response from GitHub.");
    }

    const transformedPullRequest = {
        id: pullRequest.id,
        number: pullRequest.number,
        title: pullRequest.title,
        description: pullRequest.body,
        author: pullRequest.user.login,
        state: pullRequest.state,
        createdAt: pullRequest.created_at,
        updatedAt: pullRequest.updated_at,
        merged: pullRequest.merged,
        mergeable: pullRequest.mergeable,
        headBranch: pullRequest.head.ref,
        baseBranch: pullRequest.base.ref,
        changedFiles: pullRequest.changed_files,
        commits: pullRequest.commits,
        additions: pullRequest.additions,
        deletions: pullRequest.deletions,
        htmlUrl: pullRequest.html_url,
    };

    return Response.json({
        success: true,
        data: transformedPullRequest,
    });
}

// getPullRequestFiles() : This is actually one of the most important controllers because it feeds the AI.
export async function getPullRequestFiles(request, context) {
    const user = await requireUser();

    const accessToken = await getGithubAccessToken(user.id);

    if (!accessToken) {
        throw new Error("GitHub connection is invalid. Please reconnect GitHub.");
    }

    const { owner, repo, pullNumber } = await context.params;

    if (!owner || !repo || !pullNumber) {
        throw new Error("Repository owner, name or pull number is missing.");
    }

    const pullRequestFilesResponse = await fetch(
        `https://api.github.com/repos/${owner}/${repo}/pulls/${pullNumber}/files`,
        {
            method: "GET",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: "application/json",
            },
        }
    );

    if (!pullRequestFilesResponse.ok) {
        throw new Error("Failed to fetch GitHub pull request files.");
    }

    const pullRequestFiles = await pullRequestFilesResponse.json();

    if (!Array.isArray(pullRequestFiles)) {
        throw new Error("Invalid pull request files response from GitHub.");
    }

    const transformedPullRequestFiles = pullRequestFiles.map((file) => {
        return {
            sha: file.sha, // identifies the exact file version.
            filename: file.filename, // tells the AI which file changed
            status: file.status, // added, modified, removed, renamed.
            additions: file.additions, // number of added lines
            deletions: file.deletions, // number of removed lines
            changes: file.changes, // total changed lines
            patch: file.patch ?? null, // the actual code diff, the most important field because the AI reviews this.
        };
    });

    return Response.json({
        success: true,
        data: transformedPullRequestFiles,
    });
}    