-- AlterTable
ALTER TABLE "Review" ADD COLUMN     "githubReviewUrl" TEXT,
ADD COLUMN     "headSha" TEXT,
ADD COLUMN     "postedAt" TIMESTAMP(3);
