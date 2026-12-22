-- Отложенная часть черновика, который отправил менеджер («Вас записать?»): ждёт на сервере, а не в браузере
ALTER TABLE "InstagramContact" ADD COLUMN "draftDelayed" JSONB;

-- Низкий баланс sms.by: порог в рублях (0 — не предупреждать) и когда предупредили в последний раз
ALTER TABLE "SmsSettings" ADD COLUMN "lowBalanceLimit" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN "lowBalanceNotifiedAt" TIMESTAMP(3);
