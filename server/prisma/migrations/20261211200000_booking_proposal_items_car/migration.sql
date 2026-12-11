-- Предложение записи от бота: машина из справочника и позиции с согласованными ценами
ALTER TABLE "BookingProposal" ADD COLUMN "carBrandId" TEXT,
ADD COLUMN "carModelId" TEXT,
ADD COLUMN "carGenerationId" TEXT,
ADD COLUMN "carYear" TEXT,
ADD COLUMN "items" JSONB;
