# Rust Clan Companion

Веб-приложение и Telegram-бот для клана в Rust. Работает **только через официальный Rust+ Companion API** (WebSocket): без чтения памяти игры, без внедрения в клиент и без читов.

MVP включает три модуля:

1. **Тревоги и турели.** Срабатывание Smart Alarm → тревога с защитой от повторов (кулдаун на устройство) → сообщение в Telegram с кнопкой «Включить турели». Турели включаются через группы Smart Switch официальной командой `setEntityValue(true)`. Каждое действие пишется в лог: кто, когда, статус, ответ сервера.
2. **Карта клана.** Карта Rust+ (Leaflet, `CRS.Simple`) и слои: зоны с тирами (Тир 2 подсвечен), монументы с тегами (приоритет, активность, лут, переработчик, риск, заметка), базы (цвет, статус, размер клана, заметки, фото, теги), магазины, живые позиции тиммейтов (`getTeamInfo` с безопасным интервалом). Метки синхронизируются через Socket.io, история изменений хранится в БД.
3. **Печи, миксер и таймеры.** Калькуляторы печей (обычная, большая, электрическая): руда, топливо, время, остатки, раскладка по слотам. Пресеты миксера и расчёт партий. Таймеры на BullMQ/Redis с напоминанием в Telegram за N минут до готовности и сообщением «готово».

Дополнительно: упрощённая оценка цен вендингов по истории сервера (медиана за 12 ч, отклонение в %, цветовые пороги, «Недостаточно данных», пометка опта). Это не полноценная BI-аналитика.

## Стек

- **Backend:** Node.js 20+, TypeScript, Express, Socket.io, `@liamcottle/rustplus.js`, BullMQ + Redis, PostgreSQL (`pg`), grammy (Telegram), zod, JWT + scrypt.
- **Frontend:** React 19, Vite, Tailwind CSS, Leaflet, lucide-react, socket.io-client.
- **Инфраструктура:** Docker Compose (PostgreSQL 16, Redis 7, server, worker, nginx + web).

## Структура

```
RustClanCompanion/
├─ shared/src/            общие типы, расчёт цен, калькуляторы печей/миксера
├─ server/src/
│  ├─ rustplus/           транспорт, очередь команд, сессия, менеджер сессий
│  ├─ modules/            alerts, turrets, map, vending, timers
│  ├─ bot/                Telegram-бот и уведомления
│  ├─ http/               REST API
│  ├─ db/                 пул, миграция, schema.sql
│  ├─ auth/               пароли, JWT, роли
│  └─ index.ts, worker.ts точки входа API и воркера таймеров
├─ server/tests/          unit-тесты (vitest)
├─ web/src/               React-приложение (страницы, компоненты, демо-клиент)
├─ docs/                  архитектура, план этапов, привязка Rust+
├─ docker-compose.yml, Dockerfile.server, Dockerfile.web
└─ .env.example
```

## Быстрый старт на Windows 11

Скачай проект (репозиторий: https://github.com/sashaster-cmd/RustClanCompanion):

```powershell
git clone https://github.com/sashaster-cmd/RustClanCompanion.git C:\RustClanCompanion
```

Затем открой папку проекта и дважды щёлкни `install.cmd` (или запусти `powershell -ExecutionPolicy Bypass -File scripts\install.ps1`).

Скрипт проверит и при необходимости поставит Docker Desktop, создаст `.env` со случайными секретами, соберёт и запустит контейнеры, включит ежедневное автообновление и откроет `http://localhost:8080`.

Пошаговая инструкция, включая привязку Rust+ сервера: [docs/WINDOWS_INSTALL.md](docs/WINDOWS_INSTALL.md).

## Быстрый старт (Docker Compose, вручную)

Нужны Docker и Docker Compose v2.

```bash
cp .env.example .env
# отредактируй .env: JWT_SECRET, POSTGRES_PASSWORD, TELEGRAM_BOT_TOKEN (если нужен бот), при желании ADMIN_USERNAME/ADMIN_PASSWORD
docker compose up -d --build
```

Открой `http://localhost:8080`:
- если `ADMIN_USERNAME`/`ADMIN_PASSWORD` не заданы — мастер первого запуска создаст администратора;
- далее добавь участников и Rust+ сервер в разделе «Настройки».

Логи: `docker compose logs -f server worker`. Порт веб-интерфейса задаётся переменной `WEB_PORT` (по умолчанию `8080`).

> Миграции PostgreSQL запускаются автоматически при старте `server`.

## Автообновление

`scripts/update.ps1` (Windows) делает `git pull --ff-only`, пересобирает изменившиеся контейнеры и чистит старые образы. `install.ps1` регистрирует его в Планировщике Windows (задача `RustClanCompanion-AutoUpdate`, каждый день в 05:00). Журнал — `update.log`. Выключить: `install.cmd -NoAutoUpdate` или `Unregister-ScheduledTask -TaskName 'RustClanCompanion-AutoUpdate' -Confirm:$false`. На Linux добавь ту же команду в cron: `cd /path/RustClanCompanion && git pull --ff-only && docker compose up -d --build --remove-orphans && docker image prune -f`.

## Локальная разработка (без Docker)

Нужны Node.js 20+, PostgreSQL и Redis (локально или в контейнерах).

```bash
cp .env.example .env
npm install
npm run db:migrate -w server   # или миграция пройдёт сама при старте API
npm run dev:server             # API + Rust+ + бот, http://localhost:3000
npm run dev:worker             # воркер таймеров (второй терминал)
npm run dev:web                # фронтенд, http://localhost:5173 (прокси /api и /socket.io на 3000)
```

Демо-режим фронтенда без backend (данные в памяти): открой `http://localhost:5173/?demo=1`.

### Проверки

```bash
npm run typecheck              # server + web
npm run test                   # unit-тесты сервера (31 тест)
npm run build                  # сборка фронтенда
```

## Переменные окружения

Все параметры описаны в `.env.example`. Основные: `JWT_SECRET`, `DATABASE_URL`, `REDIS_URL`, `TELEGRAM_BOT_TOKEN`, `WEB_ORIGIN`, лимиты Rust+ (`RUSTPLUS_*`), параметры цен (`VENDING_*`).

## Привязка Rust+ сервера

Нужны: хост, **порт Rust+** (обычно `28082`, не игровой), SteamID64 и `playerToken`. Пошаговая инструкция для Windows 11 — в [docs/WINDOWS_INSTALL.md](docs/WINDOWS_INSTALL.md), подробно о токене и ошибках — в [docs/RUSTPLUS_PAIRING.md](docs/RUSTPLUS_PAIRING.md).

## Telegram-бот

1. Создай бота у `@BotFather`, положи токен в `TELEGRAM_BOT_TOKEN`.
2. Перезапусти `server`. В «Настройках» у каждого сервера есть код привязки.
3. Отправь в нужном чате `/link <код>`. Туда придут тревоги, напоминания таймеров и сообщение о готовности.
4. Команды: `/status`, `/alerts`, `/turrets`, `/link <код>`. У тревоги есть inline-кнопка «Включить турели».

## Роли

- **Админ:** серверы и токены, устройства, группы турелей, пользователи/роли, обновление карты.
- **Участник:** метки и зоны, таймеры, подтверждение тревог, включение/выключение турелей, просмотр карты и магазинов.

## Документация

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — архитектура, потоки данных, таблицы, API и события.
- [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md) — план по этапам и статус готовности.
- [docs/RUSTPLUS_PAIRING.md](docs/RUSTPLUS_PAIRING.md) — привязка сервера и получение токена.

## Честные ограничения MVP

- Срабатывания тревог идут только со Smart Alarm (не с датчиков дверей/камер).
- Позиции команды и цены вендингов обновляются с паузами (rate-limit protection), это не мгновенный стрим.
- Пресеты миксера — стартовые ориентиры; значения стоит сверять с текущей версией Rust и при необходимости переопределить через API.
- Словарь названий предметов вендинга неполный: неизвестные ID показываются как «Товар #ID».
- Оценка цен — упрощённая (медиана и отклонение), без графиков и прогнозов.

## Этика и безопасность

Только официальный Rust+ Companion API. Никакого чтения памяти, инжектов, макросов и обхода правил Facepunch. Токены и пароли хранятся на сервере клана; не публикуй `.env` и не коммить токены.
