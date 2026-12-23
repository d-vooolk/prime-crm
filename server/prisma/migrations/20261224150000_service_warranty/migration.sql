-- Гарантийная услуга: закрытая запись с ней — гарантийный возврат (дашборд, карточка сотрудника).
-- warrantyServiceman — чья это гарантия, если её делал другой сотрудник; NULL — основной сотрудник записи
BEGIN;
ALTER TABLE "Service" ADD COLUMN "isWarranty" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Service" SET "isWarranty" = true WHERE "name" ILIKE '%гарантийн%';

ALTER TABLE "RecordItem" ADD COLUMN "warrantyServiceman" TEXT;
CREATE INDEX "RecordItem_warrantyServiceman_idx" ON "RecordItem"("warrantyServiceman");
ALTER TABLE "RecordItem" ADD CONSTRAINT "RecordItem_warrantyServiceman_fkey"
  FOREIGN KEY ("warrantyServiceman") REFERENCES "Serviceman"("name") ON DELETE RESTRICT ON UPDATE CASCADE;
COMMIT;
