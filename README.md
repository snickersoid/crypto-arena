# Crypto Arena

[Русская версия](README.ru.md)

Crypto Arena is a prediction/arena game: API with exchange sync, a Next.js web client and a Telegram bot. Currently scaled down to a minimum in production.

## Stack

TypeScript, Next.js, PostgreSQL, Docker, TON, Fastify

## Run

```bash
npm install
cp .env.example .env   # fill in your own values
npm start
```

Docker: `docker compose up -d --build` (see the compose file; provide your own `.env`).

The repository does not contain any secrets, player data, databases or logs. Every runtime secret is read from environment variables (see `.env.example`).

## Links

- (none)

## Status

This is a snapshot of a live production game. Changes made by the game's autopilot and developers are synchronized here once a day as real code changes.

## License

All rights reserved (see `LICENSE`).
