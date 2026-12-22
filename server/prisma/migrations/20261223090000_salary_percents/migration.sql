BEGIN;

-- Проценты сотрудников и цена модуля запоминаются в позиции при закрытии сделки
ALTER TABLE "RecordItem" ADD COLUMN "salaryPercents" JSONB,
ADD COLUMN "equipmentCost" DECIMAL(14,2);

CREATE INDEX "RecordItem_servicemanName_idx" ON "RecordItem"("servicemanName");

-- Уже закрытые сделки закрепляются по действующим сейчас процентам: прежние нигде не сохранялись
WITH workers AS (
  SELECT DISTINCT i."id" AS item_id, i."serviceId", e->>'name' AS name
  FROM "RecordItem" i
  JOIN "Deal" d ON d."recordId" = i."recordId"
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(i."servicemanSplit") = 'array' THEN i."servicemanSplit" ELSE '[]'::jsonb END) e
  UNION
  SELECT i."id", i."serviceId", i."servicemanName"
  FROM "RecordItem" i
  JOIN "Deal" d ON d."recordId" = i."recordId"
  WHERE i."servicemanName" IS NOT NULL AND jsonb_typeof(i."servicemanSplit") IS DISTINCT FROM 'array'
), percents AS (
  SELECT w.item_id, jsonb_agg(jsonb_build_object(
    'name', w.name, 'percent', COALESCE(s."customPercent", c."customPercent", m."profitPercent", 0))) AS value
  FROM workers w
  JOIN "Service" s ON s."id" = w."serviceId"
  JOIN "Category" c ON c."id" = s."categoryId"
  LEFT JOIN "Serviceman" m ON m."name" = w.name
  GROUP BY w.item_id
)
UPDATE "RecordItem" i SET "salaryPercents" = p.value FROM percents p WHERE p.item_id = i."id";

-- Цена модуля, которая была вычтена из прибыли закрытой позиции
UPDATE "RecordItem" i SET "equipmentCost" = GREATEST(0, i."price" * i."quantity" - i."netProfit")
FROM "Deal" d, "Service" s
WHERE d."recordId" = i."recordId" AND s."id" = i."serviceId"
  AND s."hasEquipment" AND NOT s."isProduct" AND i."equipmentId" IS NOT NULL AND i."netProfit" IS NOT NULL;

-- Модули сделки (карточка, акт, договор) — по позициям записи: раньше при правке закрытой сделки не обновлялись
CREATE TEMP TABLE "_stale_deals" ON COMMIT DROP AS
SELECT d."id", d."recordId" FROM "Deal" d
WHERE (SELECT array_agg(i."equipmentId" ORDER BY i."equipmentId") FROM "RecordItem" i
       WHERE i."recordId" = d."recordId" AND i."equipmentId" IS NOT NULL)
  IS DISTINCT FROM
      (SELECT array_agg(e."equipmentId" ORDER BY e."equipmentId") FROM "DealEquipment" e WHERE e."dealId" = d."id");
DELETE FROM "DealEquipment" WHERE "dealId" IN (SELECT "id" FROM "_stale_deals");
INSERT INTO "DealEquipment" ("id", "dealId", "equipmentId")
SELECT gen_random_uuid()::text, s."id", i."equipmentId"
FROM "_stale_deals" s JOIN "RecordItem" i ON i."recordId" = s."recordId" WHERE i."equipmentId" IS NOT NULL;

-- Заказ VDF исполнен, а его расход из кассы удалён: снова ждёт оплаты
UPDATE "VdfOrder" o SET "status" = 'PENDING', "executedAt" = NULL, "executedByName" = NULL, "updatedAt" = now()
WHERE o."status" = 'EXECUTED' AND NOT EXISTS (SELECT 1 FROM "VdfOrderPayment" p WHERE p."orderId" = o."id");

COMMIT;
