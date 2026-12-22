-- Одинаковых машин у клиента может быть несколько (автопарк юрлица): их различает гос. номер
DROP INDEX "Car_clientId_brandId_modelId_year_key";
CREATE INDEX "Car_clientId_brandId_modelId_year_idx" ON "Car"("clientId", "brandId", "modelId", "year");

-- Перенос записи: SMS клиенту и новое напоминание
ALTER TABLE "Record" ADD COLUMN "scheduledChangedAt" TIMESTAMP(3);
ALTER TYPE "SmsType" ADD VALUE 'RESCHEDULED';
ALTER TABLE "SmsSettings" ADD COLUMN "rescheduleTemplate" TEXT NOT NULL DEFAULT 'Здравствуйте, {{clientName}}! Ваша запись перенесена на {{date}} в {{time}}. {{carBrand}} {{carModel}}{{plateNumber}}. Ждём вас! {{companyName}}';

-- Источник «Сайт» подставляется в запись по заявке с сайта
INSERT INTO "ClientSource" ("id", "name", "sortOrder")
SELECT 'src_site', 'Сайт', COALESCE((SELECT MAX("sortOrder") FROM "ClientSource"), 0) + 1
WHERE NOT EXISTS (SELECT 1 FROM "ClientSource" WHERE "name" ILIKE '%сайт%');
