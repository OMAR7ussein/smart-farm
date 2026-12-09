/*
  Warnings:

  - Added the required column `screenshotMime` to the `Payment` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "screenshotMime" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "expiredSentForEnd" TIMESTAMPTZ,
ADD COLUMN     "noticeSentForEnd" TIMESTAMPTZ;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "weeklyReportSentAt" TIMESTAMPTZ;
