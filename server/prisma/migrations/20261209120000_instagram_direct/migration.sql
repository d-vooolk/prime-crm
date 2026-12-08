-- AlterTable
ALTER TABLE "InstagramMessage" ADD COLUMN "sentByName" TEXT;

-- CreateTable
CREATE TABLE "InstagramContact" (
    "igUserId" TEXT NOT NULL,
    "username" TEXT,
    "name" TEXT,
    "profilePic" TEXT,
    "fetchedAt" TIMESTAMP(3),
    "readAt" TIMESTAMP(3),

    CONSTRAINT "InstagramContact_pkey" PRIMARY KEY ("igUserId")
);
