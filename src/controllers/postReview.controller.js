import { requireUser } from "@/lib/auth";
import { getGithubAccessToken } from "@/lib/github-auth";
import { prisma } from "@/lib/prisma";
import { fetchAllPullRequestFiles } from "@/lib/review/pullRequestFiles";
import {
  parseNewLines,
  reindent,
  buildCommentBody,
  buildReviewBody,
} from "@/lib/review/githubComments";

const reply = (body, status = 200) => Response.json(body, { status });

// POST /api/repositories/[owner]/[repo]/pulls/[pullNumber]/review/post
export async function postReviewToGithub(request, context) {
  try {
    const user = await requireUser();
    const accessToken = await getGithubAccessToken(user.id);

    if (!accessToken) {
      return reply({ success: false, error: "GitHub connection is invalid. Please reconnect GitHub." }, 401);
    }

    const { owner, repo, pullNumber } = await context.params;
    const prNumber = Number(pullNumber);

    // 1. The review we are going to post: the newest completed one for this pull request.
    const review = await prisma.review.findFirst({
      where: {
        userId: user.id,
        owner,
        repo,
        prNumber,
        status: "COMPLETED",
        reviewResult: { isNot: null },
      },
      orderBy: [{ completedAt: "desc" }, { createdAt: "desc" }],
      include: {
        reviewResult: {
          include: {
            // the current user's vote on each finding
            findings: { include: { feedback: { where: { userId: user.id }, select: { value: true } } } },
          },
        },
      },
    });

    if (!review) {
      return reply({ success: false, error: "No completed review to post. Run a review first." }, 404);
    }

    // Never post the same review twice.
    if (review.postedAt) {
      return reply(
        { success: false, error: "This review was already posted.", url: review.githubReviewUrl },
        409
      );
    }

    // Reviews made before this feature did not save the commit they reviewed.
    if (!review.headSha) {
      return reply(
        { success: false, error: "This review is from an older version of PRISM. Run the review again, then post it." },
        409
      );
    }

    const github = (path, options = {}) =>
      fetch(`https://api.github.com/repos/${owner}/${repo}${path}`, {
        ...options,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
      });

    // 2. Has the pull request changed since the review? If yes, the line numbers may be wrong.
    const prResponse = await github(`/pulls/${prNumber}`);

    if (!prResponse.ok) {
      throw new Error(`Failed to fetch the pull request (${prResponse.status}).`);
    }

    const pullRequest = await prResponse.json();

    if (pullRequest.head.sha !== review.headSha) {
      return reply(
        { success: false, error: "The pull request has new commits since this review. Run the review again before posting." },
        409
      );
    }

    // 3. The changed files, so we know which lines GitHub lets us comment on.
    const files = await fetchAllPullRequestFiles({ owner, repo, prNumber, accessToken });
    const linesByFile = new Map(files.map((file) => [file.filename, parseNewLines(file.patch)]));

    // 4. Split the findings: inline comments (tied to a line) and general ones.
    const result = review.reviewResult;
    const allFindings = result.findings;

    // Findings the user marked "not helpful" (thumbs down) are left out of the post.
    const findings = allFindings.filter((finding) => finding.feedback?.[0]?.value !== -1);
    const skipped = allFindings.length - findings.length;
    const inline = [];
    const general = [];

    for (const finding of findings) {
      const fileLines = linesByFile.get(finding.file);
      const start = finding.startLine;
      const end = finding.endLine ?? finding.startLine;
      const placeable = start && fileLines && fileLines.has(start) && fileLines.has(end);

      if (!placeable) {
        general.push(finding);
        continue;
      }

      const suggestion = finding.suggestedCode ? reindent(finding.suggestedCode, fileLines.get(start)) : null;

      const comment = {
        path: finding.file,
        line: end,
        side: "RIGHT",
        body: buildCommentBody(finding, suggestion),
      };

      // a comment on several lines needs where it starts too
      if (end > start) {
        comment.start_line = start;
        comment.start_side = "RIGHT";
      }

      inline.push(comment);
    }

    // 5. Create the review on GitHub.
    const createReview = (comments, body) =>
      github(`/pulls/${prNumber}/reviews`, {
        method: "POST",
        body: JSON.stringify({ commit_id: review.headSha, body, event: "COMMENT", comments }),
      });

    let response = await createReview(
      inline,
      buildReviewBody({ score: result.score, summary: result.summary, findings, general, skipped })
    );

    let fallback = false;

    // GitHub rejects the WHOLE review if one comment cannot be placed. In that case we post
    // everything inside the review text instead, so nothing is lost.
    if (response.status === 422 && inline.length > 0) {
      console.error("POST REVIEW: inline comments rejected:", await response.text());

      fallback = true;
      response = await createReview(
        [],
        buildReviewBody({ score: result.score, summary: result.summary, findings, general: findings, skipped })
      );
    }

    if (!response.ok) {
      console.error("POST REVIEW: GitHub error:", response.status, await response.text());

      throw new Error(
        response.status === 404 || response.status === 403
          ? "GitHub did not allow PRISM to post on this repository. Reconnect GitHub and make sure you have access."
          : `GitHub rejected the review (${response.status}).`
      );
    }

    const posted = await response.json();

    // 6. Remember that it was posted, so it cannot be posted twice.
    await prisma.review.update({
      where: { id: review.id },
      data: { postedAt: new Date(), githubReviewUrl: posted.html_url },
    });

    console.log("POST REVIEW: posted", { inline: fallback ? 0 : inline.length, general: fallback ? findings.length : general.length, url: posted.html_url });

    return reply({
      success: true,
      data: {
        url: posted.html_url,
        inlineComments: fallback ? 0 : inline.length,
        generalFindings: fallback ? findings.length : general.length,
        fallback,
        skippedFindings: skipped,
      },
    });
  } catch (error) {
    console.error("POST REVIEW FAILED:", error);

    return reply(
      { success: false, error: error instanceof Error ? error.message : "Could not post the review." },
      500
    );
  }
}