-- «Готов к выдаче»: авто сделано, клиент ещё не приехал. Запись остаётся активной
ALTER TABLE "Record" ADD COLUMN "readyAt" TIMESTAMP(3);
