# Territories

Настольная стратегическая игра на поле **15×40** (Vite + React + Rust/WASM + ONNX/NNUE + `boardgame.io`).

---

## Быстрый старт (локально)

### Требования
- **Node.js 20+** (рекомендуется 22–24)
- **Rust + `wasm-pack`** *(нужны только если меняете код в `territories-wasm/`)*

### Установка зависимостей
```bash
npm install
npm --prefix server install
```

### Варианты запуска
- **Раздельные порты (по умолчанию):**
  ```bash
  npm start
  ```
  - Фронтенд: `http://localhost:5173/territories/`
  - Онлайн-бэкенд (`boardgame.io`): `http://localhost:8000`

- **Один порт (через прокси, удобно для `ngrok`):**
  ```bash
  npm start --local
  ```
  или:
  ```bash
  npm run start:local
  ```
  - Всё работает через `http://localhost:5173/territories/` (`/games` и `/socket.io` проксируются на `:8000`).
  - Для внешнего демо через один туннель:
    ```bash
    ngrok http http://127.0.0.1:5173
    ```

### Сборка
```bash
npm run build        # production-сборка фронтенда в dist/
npm run build:wasm   # пересборка Rust/WASM в src/pkg/ (при изменении territories-wasm/)
```

---

## Деплой онлайн-сервера (`server/`) на VPS

Онлайн-комнаты работают на `boardgame.io` + `Socket.IO` в папке `server/`.

### 1. Подготовка VPS (Ubuntu/Debian)
Установите Node.js (20+) и `pm2` для автозапуска:
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs nginx
sudo npm install -g pm2
```

### 2. Копирование и запуск `server/`
Загрузите папку `server/` на сервер (например, через `git clone` в `/var/www/territories`):
```bash
cd /var/www/territories/server
npm install --omit=dev
```

Запустите сервер через `pm2`:
```bash
PORT=8000 CLIENT_ORIGIN="https://<ваш-логин>.github.io" pm2 start index.js --name territories-server
pm2 save
pm2 startup
```
> По умолчанию в `server/index.js` уже разрешены CORS-запросы с `https://lehasvv2009.github.io` и `https://kirwjb.github.io`. Если домен другой — передайте его в `CLIENT_ORIGIN` (можно несколько через запятую).

### 3. Настройка HTTPS через Nginx (обязательно для GitHub Pages)
Так как GitHub Pages работает по HTTPS, браузер требует подключаться к бэкенду тоже по `https://` / `wss://`:

1. Привяжите домен (например, `api.example.com`) к IP вашего VPS.
2. Создайте конфиг `/etc/nginx/sites-available/territories-api`:
   ```nginx
   server {
       listen 80;
       server_name api.example.com;

       location / {
           proxy_pass http://127.0.0.1:8000;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection "upgrade";
           proxy_set_header Host $host;
           proxy_set_header X-Real-IP $remote_addr;
       }
   }
   ```
3. Включите сайт и выпустите SSL-сертификат (Let's Encrypt):
   ```bash
   sudo ln -s /etc/nginx/sites-available/territories-api /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo apt-get install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d api.example.com
   ```
4. Проверьте работу:
   ```bash
   curl https://api.example.com/games/territories
   ```
   Ожидаемый ответ: `{"matches":[]}`.

---

## Деплой фронтенда на GitHub Pages

В репозитории уже настроен workflow `.github/workflows/deploy.yml`, который автоматически собирает проект и публикует папку `dist/` при пуше в ветку `main` или `master`.

### 1. Привязка адреса бэкенда (`VITE_API_URL`)
Чтобы онлайн-лобби сразу подключалось к вашему VPS без ручного ввода URL, добавьте в `.github/workflows/deploy.yml` переменную окружения на шаге `npm run build`:

```yaml
      - run: npm run build
        env:
          VITE_API_URL: https://api.example.com
```
*(Либо можно задать её через GitHub Actions Secrets/Variables как `${{ vars.VITE_API_URL }}`.)*

### 2. Включение GitHub Pages в репозитории
1. Откройте на GitHub: **Settings → Pages**.
2. В разделе **Build and deployment → Source** выберите **GitHub Actions**.

### 3. Публикация
Смержите рабочую ветку в `main` (или `master`) и сделайте `git push`:
```bash
git checkout main
git merge feature/whale-3.0-nnue
git push origin main
```
После завершения workflow во вкладке **Actions** игра будет доступна по адресу:
`https://<ваш-логин>.github.io/territories/`
