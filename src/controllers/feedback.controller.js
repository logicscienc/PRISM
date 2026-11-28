import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

// PUT /api/findings/[findingId]/feedback   body: { "value": 1 | -1 | 0 }
// 1 = helpful (thumbs up), -1 = not helpful (thumbs down), 0 = remove my vote
export async function rateFinding(request, context) {
  try {
    const user = await requireUser();
    const { findingId } = await context.params;
    const { value } = await request.json();

    if (![1, -1, 0].includes(value)) {
      return Response.json({ success: false, error: "The vote must be 1, -1 or 0." }, { status: 400 });
    }

    // A user may only vote on findings that belong to their own reviews.
    const finding = await prisma.reviewFinding.findFirst({
      where: { id: findingId, reviewResult: { review: { userId: user.id } } },
      select: { id: true },
    });

    if (!finding) {
      return Response.json({ success: false, error: "Finding not found." }, { status: 404 });
    }

    if (value === 0) {
      await prisma.findingFeedback.deleteMany({ where: { findingId, userId: user.id } });
    } else {
      // one vote per user per finding: create it, or change the existing one
      await prisma.findingFeedback.upsert({
        where: { findingId_userId: { findingId, userId: user.id } },
        update: { value },
        create: { findingId, userId: user.id, value },
      });
    }

    return Response.json({ success: true, data: { value } });
  } catch (error) {
    console.error("RATE FINDING FAILED:", error);

    return Response.json({ success: false, error: "Could not save your vote." }, { status: 500 });
  }
}