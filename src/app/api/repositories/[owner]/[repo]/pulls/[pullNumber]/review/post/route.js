import { postReviewToGithub } from "@/controllers/postReview.controller";

export async function POST(request, context) {
  return postReviewToGithub(request, context);
}