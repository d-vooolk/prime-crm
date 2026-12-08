-- CreateEnum
CREATE TYPE "BookingProposalStatus" AS ENUM ('PENDING', 'RECORDED', 'REJECTED');

-- CreateTable
CREATE TABLE "BookingProposal" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "phone" TEXT,
    "car" TEXT,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "serviceIds" TEXT[],
    "amount" DECIMAL(14,2) NOT NULL,
    "summary" TEXT,
    "status" "BookingProposalStatus" NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "handledAt" TIMESTAMP(3),
    "handledByName" TEXT,
    "recordId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingSettings" (
    "id" TEXT NOT NULL,
    "dailyLimit" DECIMAL(14,2) NOT NULL DEFAULT 3500,

    CONSTRAINT "BookingSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BookingProposal_status_scheduledAt_idx" ON "BookingProposal"("status", "scheduledAt");

-- AddForeignKey
ALTER TABLE "BookingProposal" ADD CONSTRAINT "BookingProposal_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "Record"("id") ON DELETE SET NULL ON UPDATE CASCADE;

