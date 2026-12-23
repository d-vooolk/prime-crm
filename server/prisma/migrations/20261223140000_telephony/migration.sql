-- CreateEnum
CREATE TYPE "CallDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "CallStatus" AS ENUM ('SUCCESS', 'MISSED', 'CANCEL', 'BUSY', 'NOT_AVAILABLE', 'NOT_ALLOWED', 'NOT_FOUND');

-- CreateEnum
CREATE TYPE "CallAiStatus" AS ENUM ('PENDING', 'DONE', 'ERROR');

-- AlterTable
ALTER TABLE "Serviceman" ADD COLUMN     "pbxLogin" TEXT;

-- CreateTable
CREATE TABLE "TelephonySettings" (
    "id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "domain" TEXT,
    "apiKey" TEXT,
    "crmToken" TEXT,
    "recordingsRole" TEXT NOT NULL DEFAULT 'Директор',
    "incomingPush" BOOLEAN NOT NULL DEFAULT true,
    "routeToReceptionist" BOOLEAN NOT NULL DEFAULT false,
    "aiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastSyncAt" TIMESTAMP(3),
    "lastSyncError" TEXT,
    "lastWebhookAt" TIMESTAMP(3),

    CONSTRAINT "TelephonySettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelephonyNumber" (
    "telnum" TEXT NOT NULL,
    "name" TEXT,
    "clientSourceId" TEXT,
    "closedDayRouteId" TEXT,
    "syncedDays" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "syncedRouteId" TEXT,

    CONSTRAINT "TelephonyNumber_pkey" PRIMARY KEY ("telnum")
);

-- CreateTable
CREATE TABLE "PhoneCall" (
    "id" TEXT NOT NULL,
    "callId" TEXT NOT NULL,
    "direction" "CallDirection" NOT NULL,
    "status" "CallStatus" NOT NULL,
    "phone" TEXT NOT NULL,
    "pbxNumber" TEXT,
    "userLogin" TEXT,
    "userName" TEXT,
    "groupName" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "waitSec" INTEGER NOT NULL DEFAULT 0,
    "durationSec" INTEGER NOT NULL DEFAULT 0,
    "recordUrl" TEXT,
    "rating" INTEGER,
    "campaign" TEXT,
    "handledAt" TIMESTAMP(3),
    "handledByName" TEXT,
    "aiStatus" "CallAiStatus",
    "aiSummary" TEXT,
    "aiNextStep" TEXT,
    "aiTranscript" TEXT,
    "aiCost" DOUBLE PRECISION,
    "aiAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhoneCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PhoneCall_callId_key" ON "PhoneCall"("callId");

-- CreateIndex
CREATE INDEX "PhoneCall_startedAt_idx" ON "PhoneCall"("startedAt");

-- CreateIndex
CREATE INDEX "PhoneCall_phone_startedAt_idx" ON "PhoneCall"("phone", "startedAt");

-- AddForeignKey
ALTER TABLE "TelephonyNumber" ADD CONSTRAINT "TelephonyNumber_clientSourceId_fkey" FOREIGN KEY ("clientSourceId") REFERENCES "ClientSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

