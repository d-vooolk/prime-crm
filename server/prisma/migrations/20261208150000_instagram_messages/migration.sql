-- CreateTable
CREATE TABLE "InstagramMessage" (
    "id" TEXT NOT NULL,
    "mid" TEXT NOT NULL,
    "igUserId" TEXT NOT NULL,
    "fromUs" BOOLEAN NOT NULL,
    "text" TEXT,
    "attachments" JSONB,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstagramMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstagramMessage_mid_key" ON "InstagramMessage"("mid");

-- CreateIndex
CREATE INDEX "InstagramMessage_igUserId_sentAt_idx" ON "InstagramMessage"("igUserId", "sentAt");

