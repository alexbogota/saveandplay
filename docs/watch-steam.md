# Список ожидания Steam и страница «Is GTA 6 on PC?»

Вернуться: [PROJECT.md](../PROJECT.md). Сделано 17 декабря 2026 (идея 2 из `docs/growth-review.md`, раздел «GTA и новые разделы»).

## Зачем
GTA VI вышла 19 ноября 2026 только на PS5 и Xbox Series X|S. На PC её ищут каждый день («is gta 6 on pc yet», «gta 6 pc release date»), а «скачать GTA 6 на PC» сейчас всегда обман. Страница `/gta-6-pc/` отвечает честно и сама следит за Steam.

## Как работает
- Список игр в блоке `watchSteam` в `data/deals-rules.json`: `id`, `title` (что искать), `match` (регулярное выражение для названия в Steam), `page`. Сейчас одна игра: Grand Theft Auto VI. Новая игра = новая строка, код не меняется.
- `scripts/watch-steam.mjs` (код `scripts/lib/watch-steam.mjs`) раз в день, шаг «Check the watch list on Steam» в workflow «Update deals»: один запрос к поиску магазина Steam (`store.steampowered.com/api/storesearch`) на игру, итог в `data/watch-steam.json`. Сбой шага не останавливает цены.
- Появилась игра в Steam: утренняя сигнализация пишет первой строкой «НОВОСТЬ: … появилась в Steam», страница сама переключается на «A Steam store page is up» со ссылкой. Тогда Claude перечитывает страницы Rockstar и Take-Two, переписывает факты на странице (`src/pages/gta-6-pc.astro`, дата `FACTS_READ`) и готовит пост.
- Проверка не шла 72 часа: сигнализация пишет и это (`maxWatchAgeHours` в `data/health.json`).
- На странице: что подтвердили Rockstar (официальная страница игры) и Take-Two (новость 20 ноября 2026), дата ежедневной проверки Steam, предупреждение про «PC download», «ключи» и «эмуляторы», во что играть на PC сейчас (гиды про серверы FiveM и RedM), карточки скидок похожих игр официальных магазинов, если они есть в `data/deals.json` сегодня.
- Слухов о дате выхода на PC на странице нет нарочно: только то, что опубликовали Rockstar или Take-Two.
- Вручную: `npm run watch-steam -- --dry-run`, проверки `npm run watch-steam:test`.

## Чего пока нет
- Поста про страницу в Bluesky (посты к статьям программа берёт только из черновиков раздела Guides).
- Ответов под постами «is GTA 6 on PC» в Bluesky: можно добавить запросы в поиск комментариев (`data/comments-accounts.json`), если владелец захочет.
