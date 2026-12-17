-- CreateEnum
CREATE TYPE "ItemSide" AS ENUM ('LEFT', 'RIGHT', 'PAIR');

-- AlterTable
ALTER TABLE "Service" ADD COLUMN "bySides" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "RecordItem" ADD COLUMN "side" "ItemSide";
