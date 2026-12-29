# Запуск на Windows 11 и привязка Rust+ (кратко)

## Что нужно

- Windows 11, 4 ГБ свободного места, интернет.
- Docker Desktop. Если его нет, установщик попробует поставить его сам (через `winget`).
- Для получения `playerToken` — Node.js 20+ (нужен только для команд `npx`). Ставится так: `winget install -e --id OpenJS.NodeJS.LTS`.

## Шаг 1. Скачай проект

Скачай папку `RustClanCompanion` на компьютер (например, в `C:\RustClanCompanion`).

Для автообновлений папка должна быть git-репозиторием. Клонируй проект с GitHub:

```powershell
git clone https://github.com/sashaster-cmd/RustClanCompanion.git C:\RustClanCompanion
```

Git можно поставить так: `winget install -e --id Git.Git`. Если папка без git, приложение всё равно работает — просто обновлять придётся вручную.

## Шаг 2. Установи и запусти (один раз)

Открой папку `RustClanCompanion` и дважды щёлкни **`install.cmd`**.

Или в PowerShell:

```powershell
cd C:\RustClanCompanion
powershell -ExecutionPolicy Bypass -File scripts\install.ps1
```

Скрипт сам:
1. проверит Docker Desktop (если его нет — поставит через `winget`; после установки может понадобиться перезагрузка — тогда запусти `install.cmd` ещё раз);
2. запустит Docker Desktop и дождётся его готовности;
3. создаст `.env` со случайными `JWT_SECRET` и паролем базы;
4. соберёт и запустит контейнеры (первый раз 2–5 минут);
5. включит ежедневное автообновление в 05:00 (задача `RustClanCompanion-AutoUpdate`);
6. откроет в браузере `http://localhost:8080`.

Порт можно задать так: `install.cmd -WebPort 8090`. Отключить автообновление: `install.cmd -NoAutoUpdate`.

## Шаг 3. Первый вход

На странице `http://localhost:8080` создай администратора клана (логин и пароль). Это происходит один раз.

## Шаг 4. Привяжи Rust+ сервер

Нужны 4 значения: адрес сервера, порт Rust+, твой SteamID64 и `playerToken`.

1. **SteamID64** возьми на `steamid.io` (число вида `76561198000000000`).
2. **Адрес и порт Rust+** видны в игре: меню Rust → Rust+ (или в мобильном приложении Rust+ в деталях сервера). Порт Rust+ обычно `28082`, это **не** игровой порт.
3. **playerToken** получи так:
   - поставь Node.js 20+ (см. выше), открой PowerShell;
   - выполни `npx @liamcottle/rustplus.js fcm-register` и войди через Google по ссылке из подсказки;
   - выполни `npx @liamcottle/rustplus.js fcm-listen`;
   - в игре нажми **Pair** у сервера (или отсканируй QR из Rust+);
   - в окне PowerShell появится уведомление с `playerToken`, `ip`, `port`, `playerId` — скопируй значения.
4. В веб-интерфейсе открой **Настройки → Добавить сервер**, вставь значения и нажми «Добавить и подключить».
5. Через несколько секунд статус сервера станет «подключён». Карта, тиммейты и магазины подтянутся сами.

Подробнее о привязке и ошибках подключения — в [RUSTPLUS_PAIRING.md](RUSTPLUS_PAIRING.md).

## Шаг 5. Telegram-бот (необязательно)

1. Создай бота у `@BotFather`, скопируй токен.
2. Открой `C:\RustClanCompanion\.env` в Блокноте, вставь токен в `TELEGRAM_BOT_TOKEN=` и сохрани.
3. В PowerShell перезапусти контейнеры: `cd C:\RustClanCompanion; docker compose up -d`.
4. В **Настройках** приложения скопируй код привязки сервера и отправь в нужном чате `/link <код>`.

## Обновления

- **Автообновление:** задача Планировщика Windows запускает `scripts\update.ps1` каждый день в 05:00. Скрипт делает `git pull`, пересобирает изменившиеся контейнеры и очищает старые образы. Данные в томах Docker сохраняются. Журнал: `update.log` в папке проекта.
- **Вручную:** `powershell -ExecutionPolicy Bypass -File scripts\update.ps1`.
- **Выключить автообновление:** `Unregister-ScheduledTask -TaskName 'RustClanCompanion-AutoUpdate' -Confirm:$false`.

## Полезные команды

```powershell
docker compose logs -f server worker   # логи
docker compose down                    # остановить
docker compose up -d                   # запустить снова
```

## Если что-то не так

- **«Docker не запустился»** — открой Docker Desktop, дождись «Engine running», запусти `install.cmd` снова.
- **Порт 8080 занят** — запусти `install.cmd -WebPort 8090` и открой `http://localhost:8090`.
- **Сервер Rust+ не подключается** — проверь порт Rust+ (не игровой), доступность сервера из интернета и что хостинг не отключил Rust+. В «Настройках» нажми «Переподключить».
- **Токен не приходит в `fcm-listen`** — отвяжи сервер от старого телефона (Rust+ → Unpair) и повтори привязку.
