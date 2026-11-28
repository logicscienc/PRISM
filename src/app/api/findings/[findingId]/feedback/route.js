import { rateFinding } from "@/controllers/feedback.controller";

export async function PUT(request, context) {
  return rateFinding(request, context);
}