-- CreateEnum
CREATE TYPE "MailRuleAction" AS ENUM ('READ', 'NOTIFICATIONS');

-- AlterTable
ALTER TABLE "MailMessage" ADD COLUMN "isNotification" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MailRule" (
    "id" TEXT NOT NULL,
    "account" TEXT,
    "fromContains" TEXT,
    "subjectContains" TEXT,
    "action" "MailRuleAction" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MailMessage_account_isNotification_isRead_idx" ON "MailMessage"("account", "isNotification", "isRead");
