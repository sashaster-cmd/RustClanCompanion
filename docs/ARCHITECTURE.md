# Архитектура Rust Clan Companion

## Общая схема

```
Браузер (React + Vite + Tailwind + Leaflet, CRS.Simple)
   │  REST /api/*  +  Socket.io (события в реальном времени)
   ▼
nginx (статика + прокси /api и /socket.io)
   ▼
server (Node.js + TS):
   ├─ Express API + Socket.io
   ├─ RustSessionManager ──► RustPlusSession (на каждый сервер)
   │        ├─ RustPlusTransport (@liamcottle/rustplus.js)
   │        ├─ CommandQueue (мин. интервал, таймаут, лимит очереди)
   │        ├─ авто-реконнект с экспоненциальной задержкой
   │        └─ опрос getTeamInfo / маркеров / getMap по расписанию
   ├─ AlertService (Smart Alarm → дебаунс/кулдаун → БД → Telegram + socket)
   ├─ TurretService (группы Smart Switch → setEntityValue → лог)
   ├─ MapService + MarkerService (карта, монументы, метки, история)
   ├─ VendingService (цены вендингов: история, медиана, отклонение)
   ├─ TimerService (таймеры печей/миксера → BullMQ jobs)
   └─ Telegram-бот (grammy): команды и inline-кнопки
   ▼
PostgreSQL (данные)        Redis (очередь BullMQ)        worker (таймеры → Telegram)
```

## Ключевые решения

1. **Одна Rust+ сессия на сервер.** `RustSessionManager` держит по одному `RustPlusSession` на каждый включённый Rust+ сервер (аккаунт = сохранённый `playerId`/`playerToken`). Это исключает дублирующие подключения и лишние запросы.
2. **Очередь команд.** Все команды к Rust+ (проверка устройства, `setEntityValue`, опросы) проходят через `CommandQueue` с минимальным интервалом (350 мс по умолчанию), таймаутом и ограничением длины. Это защита от rate-limit и от «шторма» нажатий.
3. **Авто-реконнект.** При обрыве сессия переподключается с нарастающей задержкой; статус уходит в UI по Socket.io.
4. **Тревоги только с Smart Alarm.** `AlertService.handleEntityChanged` реагирует на `entityChanged` для устройств типа `alarm` со значением `true`. Повторные срабатывания в пределах `cooldown_seconds` устройства игнорируются (это и дебаунс, и кулдаун). Каждая тревога пишется в `alerts`, отправляется в Telegram с inline-кнопкой «Включить турели» и рассылается в Socket.io.
5. **Турели.** Группа = список `entityId` Smart Switch. Нажатие («Включить турели» в UI или в Telegram) отправляет `setEntityValue(true)` на каждый переключатель через общую очередь. Результат (ok/error/timeout, кто, когда, ответ) пишется в `turret_actions` и показывается в логе.
6. **Карта.** `MapService` кэширует `getMap` (размер, картинка, монументы) в `map_cache`. `MarkerService` хранит пользовательские метки (зоны с тиром, базы, магазины, монументы, пины) и `marker_history` (create/update/delete со снимком и автором). Монументы из Rust+ дополняются ручными тегами в `monument_tags`. Команда (`getTeamInfo`) опрашивается не чаще раза в 10 с и рассылается событием `teamUpdate`.
7. **Цены вендингов.** `VendingService` при каждом опросе маркеров сохраняет снимок предложений (`vending_samples`) и последнее состояние (`vending_current`). Оценка — по последнему предложению каждого магазина в окне (12 ч), медиана цены за единицу, отклонение `(цена − медиана) / медиана × 100`, пороги в `shared/src/pricing.ts`. Если предложений меньше `VENDING_MIN_SAMPLES` (5) — «Недостаточно данных». Результат кэшируется на `VENDING_CACHE_SECONDS`.
8. **Таймеры.** `TimerService` создаёт запись в `timers` и две задачи BullMQ с задержкой: `remind-<id>` (за N минут до готовности) и `ready-<id>` (в момент готовности). `worker` обрабатывает их и шлёт сообщения в Telegram-чаты, привязанные к серверу. `TimerWorker` идемпотентен по статусу таймера.
9. **Роли.** `admin`: серверы/токены, устройства, группы турелей, роли, пользователи. `member`: метки, таймеры, тревоги (подтверждение/проверка), турели. Разграничение — middleware `requireAdmin` на изменяющих админ-эндпоинтах.

## Таблицы PostgreSQL (`server/src/db/schema.sql`)

`users`, `servers`, `turret_groups`, `devices`, `alerts`, `turret_actions`, `map_cache`, `map_markers`, `marker_history`, `monument_tags`, `vending_samples`, `vending_current`, `timers`, `telegram_links`, `mixer_presets`.

Миграция идемпотентна и запускается при старте API (`server/src/db/migrate.ts`).

## Socket.io

Авторизация: JWT в `socket.handshake.auth.token`. События: `sessionStatus`, `teamUpdate`, `mapUpdate`, `vendingUpdate`, `alert`, `alertAck`, `turretAction`, `markersChanged`, `monumentsChanged`.

## REST API (кратко)

- `/api/auth/{status,setup,login,me}`
- `/api/users` (admin)
- `/api/servers` (+ `/:id/link-code`, `/:id/reconnect`)
- `/api/servers/:id/devices` (+ `/:deviceId/check`), `/api/servers/:id/alerts` (+ `/:alertId/ack`)
- `/api/servers/:id/turrets/groups` (+ `/:groupId/trigger`), `/api/servers/:id/turrets/actions`
- `/api/servers/:id/map` (+ `/refresh`), `/api/servers/:id/team`, `/api/servers/:id/monuments/:token`
- `/api/servers/:id/markers` (+ `/history`, CRUD)
- `/api/servers/:id/vending` (+ `/refresh`)
- `/api/servers/:id/timers` (+ `/:timerId/cancel`)
- `/api/servers/:id/mixer-presets` (+ `/:presetId`)
