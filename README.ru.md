# Crypto Arena

[English version](README.md)

Crypto Arena - игра-арена: API с синхронизацией бирж, веб-клиент на Next.js и Telegram-бот. Сейчас в проде сведена к минимуму.

## Стек

TypeScript, Next.js, PostgreSQL, Docker, TON, Fastify

## Запуск

```bash
npm install
cp .env.example .env   # заполните своими значениями
npm start
```

Docker: `docker compose up -d --build` (see the compose file; provide your own `.env`).

В репозитории нет секретов, данных игроков, баз и логов. Все секреты читаются из переменных окружения (см. `.env.example`).

## Ссылки

- (none)

## Статус

Это срез живой боевой игры. Изменения автопилота и разработчиков игры синхронизируются сюда раз в сутки настоящими изменениями кода.

## Лицензия

Все права защищены (см. `LICENSE`).
