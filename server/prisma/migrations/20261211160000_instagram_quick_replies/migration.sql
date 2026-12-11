-- Быстрые ответы в «Директе»
-- CreateTable
CREATE TABLE "InstagramQuickReply" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstagramQuickReply_pkey" PRIMARY KEY ("id")
);
