import path from 'node:path';
import dotenv from 'dotenv';

// .env лежит в корне репозитория; локальный server/.env тоже поддерживаем.
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function str(name: string, fallback = ''): string {
  const raw = process.env[name];
  return raw === undefined ? fallback : raw;
}

export const config = {
  env: str('NODE_ENV', 'development'),
  port: int('PORT', 3000),
  webOrigin: str('WEB_ORIGIN', 'http://localhost:8080'),
  jwtSecret: str('JWT_SECRET', 'dev-only-change-me-please-32-characters-minimum'),
  adminUsername: str('ADMIN_USERNAME', ''),
  adminPassword: str('ADMIN_PASSWORD', ''),
  databaseUrl: str('DATABASE_URL', 'postgres://rustclan:rustclan@localhost:5432/rustclan'),
  redisUrl: str('REDIS_URL', 'redis://localhost:6379'),
  telegramBotToken: str('TELEGRAM_BOT_TOKEN', ''),
  telegramBotUsername: str('TELEGRAM_BOT_USERNAME', ''),
  rustplus: {
    minCommandIntervalMs: int('RUSTPLUS_MIN_COMMAND_INTERVAL_MS', 350),
    commandTimeoutMs: int('RUSTPLUS_COMMAND_TIMEOUT_MS', 8000),
    teamPollSeconds: int('RUSTPLUS_TEAM_POLL_SECONDS', 20),
    markersPollSeconds: int('RUSTPLUS_MARKERS_POLL_SECONDS', 50),
    mapRefreshHours: int('RUSTPLUS_MAP_REFRESH_HOURS', 6),
    maxQueue: int('RUSTPLUS_MAX_QUEUE', 50),
  },
  timerWorkerConcurrency: int('TIMER_WORKER_CONCURRENCY', 5),
  vending: {
    windowHours: int('VENDING_WINDOW_HOURS', 12),
    minSamples: int('VENDING_MIN_SAMPLES', 5),
    cacheSeconds: int('VENDING_CACHE_SECONDS', 45),
  },
  isTest: process.env.NODE_ENV === 'test' || process.env.VITEST === 'true',
} as const;

export type AppConfig = typeof config;
