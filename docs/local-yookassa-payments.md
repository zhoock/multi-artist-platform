# Локальные платежи через тестовую ЮKassa

Локальная разработка использует тот же платёжный контур, что и production: создание платежа, редирект на ЮKassa, возврат на исходный origin, проверка статуса через API ЮKassa. Успешный платёж подтверждается только ответом ЮKassa (polling после возврата и/или webhook). Возврат на `/pay/*` сам по себе оплату не подтверждает.

## Что нужно локально

1. Запустите `npm run dev`, `npm run dev:all` или `npm run dev:docker`.
2. Откройте сайт на том origin, с которого начинаете оплату. Обычно это `http://localhost:8888`. Return URL сохраняет этот origin, чтобы JWT в `localStorage` не потерялся.
3. Для **Premium** задайте тестовые ключи платформенного магазина:
   - `YOOKASSA_SHOP_ID`
   - `YOOKASSA_SECRET_KEY` с префиксом `test_`
4. Для **покупки альбома** артист должен сохранить тестовые `shopId` и секрет своего магазина в настройках оплаты. Нужен `ENCRYPTION_KEY`.
5. Локальный runtime отклоняет `live_` ключи. Production отклоняет `test_` ключи.

## Карты и кабинет ЮKassa

Тестовые карты: https://yookassa.ru/developers/payment-acceptance/testing-and-going-live/testing

В кабинете тестового магазина укажите return не обязательно: сайт передаёт `return_url` сам.

## Webhook

ЮKassa не может достучаться до `localhost` без публичного туннеля.

- Для первичной проверки оплаты достаточно вернуться с ЮKassa: страница статуса запросит платёж в API ЮKassa и выполнит fulfillment только при `succeeded`.
- Чтобы проверить HTTP-уведомления, поднимите туннель (ngrok, cloudflared и т.п.) и укажите в кабинете магазина:
  - `https://<tunnel-host>/api/payment-webhook`
  - события `payment.succeeded`, `payment.canceled`, при необходимости `payment.waiting_for_capture`
- Для Premium webhook нужен платформенный тестовый магазин. Для альбомов webhook задаётся в кабинете магазина артиста.

На production URL webhook: `https://smolyanoechuchelko.ru/api/payment-webhook`.

Проверка webhook не ослабляется: IP ЮKassa, повторный GET платежа, сверка суммы и metadata. Локально при `NETLIFY_DEV=true` допускается отсутствие client IP, потому что туннель/прокси часто его не передаёт.

## Автопродление

Локальный sidecar вызывает тот же renewal engine, что и production, и создаёт платежи в тестовой ЮKassa по сохранённому `payment_method_id`. Сначала пройдите обычный checkout с сохранением карты.
