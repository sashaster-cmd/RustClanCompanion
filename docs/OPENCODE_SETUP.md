# Задание для OpenCode: установить и запустить Rust Clan Companion на Windows 11

Скопируй текст ниже и отдай OpenCode как задачу.

---

Ты работаешь на Windows 11. Установи и запусти проект Rust Clan Companion с нуля. Выполняй команды по шагам, останавливайся и сообщай, если шаг не удался.

1. Проверь winget: `winget --version`. Если команда не найдена — сообщи, что нужен App Installer из Microsoft Store.
2. Установи Git, если его нет: `winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements`. Скачать вручную: https://git-scm.com/download/win
3. Установи Docker Desktop, если его нет: `winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements`. Скачать вручную: https://www.docker.com/products/docker-desktop/
4. Если Docker Desktop только что установлен — перезагрузи компьютер, затем запусти Docker Desktop и дождись надписи «Engine running».
5. Клонируй репозиторий: `git clone https://github.com/sashaster-cmd/RustClanCompanion.git C:\RustClanCompanion`
6. Перейди в папку: `cd C:\RustClanCompanion`
7. Запусти установку: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1`
   Скрипт сам создаст `.env` со случайными секретами, соберёт и запустит контейнеры, включит автообновление.
   Если нужен другой порт: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install.ps1 -WebPort 8090`
8. Проверь здоровье: открой `http://localhost:8080/api/health` (порт возьми из `.env`, переменная `WEB_PORT`).
9. Создай ярлык на рабочем столе с именем «Rust Clan Companion», который открывает `http://localhost:<порт>` в браузере по умолчанию.
10. Сообщи пользователю: ссылку для входа, что первый вход создаёт администратора клана, и что для привязки Rust+ нужны хост, порт Rust+ (обычно 28082), SteamID64 и playerToken (получают через `npx @liamcottle/rustplus.js fcm-register` и `fcm-listen`).

Ограничения:
- Не редактируй и не коммить `.env`, токены и пароли.
- Не используй читы, чтение памяти игры или внедрение в клиент Rust — только официальный Rust+ API.
- Не трогай файлы FNTune в корне workspace.
- Если Docker не запускается после установки — не удаляй его, сообщи пользователю о необходимости перезагрузки.

Дополнительные ссылки для скачивания:
- Git: https://git-scm.com/download/win
- Docker Desktop: https://www.docker.com/products/docker-desktop/
- Node.js 20+ (только для локальной разработки без Docker): https://nodejs.org/