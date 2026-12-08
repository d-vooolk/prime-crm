-- CreateEnum
CREATE TYPE "AiReplyMode" AS ENUM ('OFF', 'DRAFT', 'AUTO');

-- AlterTable
ALTER TABLE "InstagramMessage" ADD COLUMN "byAi" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "InstagramContact" ADD COLUMN "aiDraft" TEXT,
ADD COLUMN "aiDraftBooking" JSONB,
ADD COLUMN "aiDraftNote" TEXT,
ADD COLUMN "aiDraftAt" TIMESTAMP(3),
ADD COLUMN "aiPaused" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "aiPauseReason" TEXT;

-- CreateTable
CREATE TABLE "AiReplySettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "mode" "AiReplyMode" NOT NULL DEFAULT 'OFF',
    "model" TEXT NOT NULL DEFAULT 'anthropic/claude-sonnet-5.5',
    "instructions" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedByName" TEXT,

    CONSTRAINT "AiReplySettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstagramAiLog" (
    "id" TEXT NOT NULL,
    "igUserId" TEXT NOT NULL,
    "mode" "AiReplyMode" NOT NULL,
    "model" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "reply" TEXT,
    "note" TEXT,
    "toolCalls" JSONB,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cost" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "durationMs" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstagramAiLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InstagramAiLog_createdAt_idx" ON "InstagramAiLog"("createdAt");

-- CreateTable
CREATE TABLE "PushMute" (
    "userId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushMute_pkey" PRIMARY KEY ("userId","topic")
);
