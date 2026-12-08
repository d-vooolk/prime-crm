BEGIN;

-- AlterTable
ALTER TABLE "InstagramMessage" ADD COLUMN "awaitingEcho" BOOLEAN NOT NULL DEFAULT false;

-- Ответы из CRM, сохранённые дважды (по id отправки и по эху с другим mid): автор переносится
-- на эхо, запись отправки удаляется
UPDATE "InstagramMessage" e SET "sentByName" = s."sentByName"
FROM "InstagramMessage" s
WHERE e."fromUs" AND e."sentByName" IS NULL
  AND s."fromUs" AND s."sentByName" IS NOT NULL
  AND s."igUserId" = e."igUserId" AND s."text" IS NOT DISTINCT FROM e."text"
  AND s."mid" <> e."mid"
  AND abs(extract(epoch FROM (s."sentAt" - e."sentAt"))) < 120;

DELETE FROM "InstagramMessage" s
USING "InstagramMessage" e
WHERE s."fromUs" AND s."sentByName" IS NOT NULL
  AND e."fromUs" AND e."sentByName" = s."sentByName"
  AND e."igUserId" = s."igUserId" AND e."text" IS NOT DISTINCT FROM s."text"
  AND e."mid" <> s."mid"
  AND e."sentAt" < s."sentAt"
  AND abs(extract(epoch FROM (s."sentAt" - e."sentAt"))) < 120;

COMMIT;
