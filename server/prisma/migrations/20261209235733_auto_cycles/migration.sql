-- AlterEnum
ALTER TYPE "CommandType" ADD VALUE 'AUTO_NOW';

-- AlterTable
ALTER TABLE "Farm" ADD COLUMN     "autoMaxCycleLiters" DOUBLE PRECISION NOT NULL DEFAULT 2,
ADD COLUMN     "autoMaxPulses" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN     "autoPulseLiters" DOUBLE PRECISION NOT NULL DEFAULT 0.2,
ADD COLUMN     "autoSoakMin" DOUBLE PRECISION NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "IrrigationRun" ADD COLUMN     "cycleId" UUID,
ADD COLUMN     "pulse" INTEGER;

-- AlterTable
ALTER TABLE "Plot" ADD COLUMN     "moistureTarget" INTEGER NOT NULL DEFAULT 55;

-- CreateTable
CREATE TABLE "AutoCycle" (
    "id" UUID NOT NULL,
    "farmId" UUID NOT NULL,
    "plotId" UUID NOT NULL,
    "piCycleId" TEXT NOT NULL,
    "manual" BOOLEAN NOT NULL DEFAULT false,
    "commandId" UUID,
    "meta" JSONB NOT NULL DEFAULT '{}',
    "status" "RunStatus" NOT NULL,
    "reason" TEXT,
    "targetPct" DOUBLE PRECISION,
    "moistureStart" DOUBLE PRECISION,
    "moistureEnd" DOUBLE PRECISION,
    "pulses" INTEGER NOT NULL DEFAULT 0,
    "liters" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ,
    "endedAt" TIMESTAMPTZ,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AutoCycle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutoCycle_farmId_createdAt_idx" ON "AutoCycle"("farmId", "createdAt");

-- CreateIndex
CREATE INDEX "AutoCycle_plotId_status_idx" ON "AutoCycle"("plotId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AutoCycle_farmId_piCycleId_key" ON "AutoCycle"("farmId", "piCycleId");

-- AddForeignKey
ALTER TABLE "IrrigationRun" ADD CONSTRAINT "IrrigationRun_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "AutoCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutoCycle" ADD CONSTRAINT "AutoCycle_farmId_fkey" FOREIGN KEY ("farmId") REFERENCES "Farm"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutoCycle" ADD CONSTRAINT "AutoCycle_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutoCycle" ADD CONSTRAINT "AutoCycle_commandId_fkey" FOREIGN KEY ("commandId") REFERENCES "IrrigationCommand"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing plots: thresholds into 5..94 and a target above the threshold.
UPDATE "Plot" SET "moistureThreshold" = LEAST(94, GREATEST(5, "moistureThreshold"));
UPDATE "Plot" SET "moistureTarget" = LEAST(95, "moistureThreshold" + 20) WHERE "moistureTarget" <= "moistureThreshold";
