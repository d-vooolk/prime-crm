-- Удалённая категория, в которой остались скрытые услуги или товары, тоже скрывается
ALTER TABLE "Category" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "StockCategory" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
