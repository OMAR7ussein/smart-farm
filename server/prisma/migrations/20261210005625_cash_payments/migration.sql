-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'CASH';

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "note" TEXT,
ADD COLUMN     "paidAt" TIMESTAMPTZ,
ADD COLUMN     "recorded" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "screenshotPath" DROP NOT NULL,
ALTER COLUMN "screenshotMime" DROP NOT NULL;
