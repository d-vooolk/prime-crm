-- Заявки на установку из магазина vdf.by: номер заявки в магазине, он же защита от повторной доставки
BEGIN;

ALTER TABLE "SiteLead" ADD COLUMN "vdfRequestId" INTEGER;
CREATE UNIQUE INDEX "SiteLead_vdfRequestId_key" ON "SiteLead"("vdfRequestId");

-- Источник «VDF» подставляется в запись по заявке из магазина
INSERT INTO "ClientSource" ("id", "name", "sortOrder")
SELECT 'src_vdf', 'VDF', COALESCE((SELECT MAX("sortOrder") FROM "ClientSource"), 0) + 1
WHERE NOT EXISTS (SELECT 1 FROM "ClientSource" WHERE "name" ILIKE '%vdf%' OR "name" ILIKE '%вдф%');

COMMIT;
