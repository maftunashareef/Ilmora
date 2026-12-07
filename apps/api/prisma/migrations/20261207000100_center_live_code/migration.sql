-- Меняющийся код центра (Жавохир, хвосты ТЗ 03.11 и находки 23.11; ТЗ 18.11, 12.3 — Нозим): код на экране центра,
-- который меняется каждые 20 секунд, вместо постоянной наклейки — фото наклейки давало отметиться из дома у центра без
-- координат. Ключ кода центра выводится из ключа сервера (CENTER_CODE_KEY) и версии: секретов в базе нет.
-- "checkInKeyVersion" — версия ключа центра, «Сменить код» её поднимает (все показанные коды перестают действовать);
-- "checkInStaticAllowed" — принимать ли ещё постоянный код наклейки; по умолчанию да, как сейчас, пока Тимур не решит
-- про старые наклейки. Только добавляет, со значениями по умолчанию: код прошлого релиза эти столбцы не знает и не
-- трогает — откат без границы.
-- One transaction with a lock timeout (security review 11.11, №87 and №122; docs/migrations.md).
BEGIN;
SET LOCAL lock_timeout = '3s';

ALTER TABLE "Center" ADD COLUMN "checkInKeyVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "checkInStaticAllowed" BOOLEAN NOT NULL DEFAULT true;

COMMIT;
