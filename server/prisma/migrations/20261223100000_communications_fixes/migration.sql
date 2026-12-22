-- Нерабочие дни для записи ботом: «ММ-ДД» — каждый год, «ГГГГ-ММ-ДД» — один раз.
-- По умолчанию — праздники Беларуси с постоянной датой
ALTER TABLE "BookingSettings" ADD COLUMN "closedDays" TEXT[] NOT NULL DEFAULT ARRAY['01-01', '01-02', '01-07', '03-08', '05-01', '05-09', '07-03', '11-07', '12-25']::TEXT[];

-- Чьё предложение записи: бот видит и меняет свои прежние предложения этому клиенту
ALTER TABLE "BookingProposal" ADD COLUMN "igUserId" TEXT;
CREATE INDEX "BookingProposal_igUserId_idx" ON "BookingProposal"("igUserId");

-- Бот передал диалог человеку; отложенная часть ответа бота (переживает перезапуск сервера)
ALTER TABLE "InstagramContact" ADD COLUMN "waitingHumanSince" TIMESTAMP(3),
ADD COLUMN "aiDelayed" JSONB;

-- Адрес для ответа (Reply-To), если отличается от отправителя
ALTER TABLE "MailMessage" ADD COLUMN "replyTo" TEXT;
