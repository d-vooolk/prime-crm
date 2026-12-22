-- «Скрыть сумму»: запись не входит в суммы расписания (клиенты, которые ждут месяцами)
ALTER TABLE "Record" ADD COLUMN "sumHidden" BOOLEAN NOT NULL DEFAULT false;
