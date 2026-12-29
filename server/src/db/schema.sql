-- Rust Clan Companion: схема БД (PostgreSQL 14+)
-- Все данные привязаны к server_id: никакой глобальной экономики и общих меток между серверами.

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  telegram_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS servers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  port INTEGER NOT NULL DEFAULT 28082,
  player_id TEXT NOT NULL,
  player_token TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  link_code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS turret_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  switch_entity_ids BIGINT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  entity_id BIGINT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('alarm', 'switch', 'storage')),
  name TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  cooldown_seconds INTEGER NOT NULL DEFAULT 60,
  turret_group_id UUID REFERENCES turret_groups(id) ON DELETE SET NULL,
  online BOOLEAN,
  value BOOLEAN,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (server_id, entity_id)
);

CREATE TABLE IF NOT EXISTS alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  device_id UUID REFERENCES devices(id) ON DELETE SET NULL,
  device_name TEXT NOT NULL,
  entity_id BIGINT NOT NULL,
  message TEXT NOT NULL DEFAULT '',
  notified BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS alerts_server_created_idx ON alerts (server_id, created_at DESC);

CREATE TABLE IF NOT EXISTS turret_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  group_id UUID REFERENCES turret_groups(id) ON DELETE SET NULL,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('on', 'off')),
  status TEXT NOT NULL CHECK (status IN ('ok', 'error', 'timeout')),
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS turret_actions_server_created_idx ON turret_actions (server_id, created_at DESC);

CREATE TABLE IF NOT EXISTS map_cache (
  server_id UUID PRIMARY KEY REFERENCES servers(id) ON DELETE CASCADE,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  ocean_margin INTEGER NOT NULL DEFAULT 0,
  image TEXT NOT NULL DEFAULT '',
  background TEXT NOT NULL DEFAULT '',
  monuments JSONB NOT NULL DEFAULT '[]',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS map_markers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('zone', 'monument', 'base', 'shop', 'pin')),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  x DOUBLE PRECISION NOT NULL DEFAULT 0,
  y DOUBLE PRECISION NOT NULL DEFAULT 0,
  polygon JSONB,
  color TEXT NOT NULL DEFAULT '#f97316',
  icon TEXT NOT NULL DEFAULT 'pin',
  tier TEXT CHECK (tier IS NULL OR tier IN ('tier1', 'tier2', 'tier3')),
  activity TEXT CHECK (activity IS NULL OR activity IN ('high', 'medium', 'low')),
  status TEXT CHECK (status IS NULL OR status IN ('active', 'raided', 'abandoned')),
  clan_size INTEGER,
  photo_url TEXT,
  loot_tags TEXT[] NOT NULL DEFAULT '{}',
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS map_markers_server_idx ON map_markers (server_id, kind);

CREATE TABLE IF NOT EXISTS marker_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  marker_id UUID,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('create', 'update', 'delete')),
  actor TEXT NOT NULL DEFAULT '',
  snapshot JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marker_history_server_idx ON marker_history (server_id, created_at DESC);

CREATE TABLE IF NOT EXISTS monument_tags (
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  name TEXT,
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
  activity TEXT NOT NULL DEFAULT 'medium' CHECK (activity IN ('high', 'medium', 'low')),
  loot BOOLEAN NOT NULL DEFAULT FALSE,
  recycler BOOLEAN NOT NULL DEFAULT FALSE,
  risk TEXT NOT NULL DEFAULT 'low' CHECK (risk IN ('high', 'medium', 'low')),
  note TEXT NOT NULL DEFAULT '',
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, token)
);

-- Упрощённая оценка цен вендингов (без полноценного BI): последние снимки и история по серверу.
CREATE TABLE IF NOT EXISTS vending_samples (
  id BIGSERIAL PRIMARY KEY,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  marker_id BIGINT NOT NULL,
  x DOUBLE PRECISION NOT NULL DEFAULT 0,
  y DOUBLE PRECISION NOT NULL DEFAULT 0,
  shop_name TEXT NOT NULL DEFAULT '',
  item_id TEXT NOT NULL,
  item_name TEXT NOT NULL DEFAULT '',
  currency_id TEXT NOT NULL DEFAULT '',
  currency_name TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  cost INTEGER NOT NULL DEFAULT 0,
  unit_price DOUBLE PRECISION NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vending_samples_lookup_idx ON vending_samples (server_id, item_id, captured_at DESC);

CREATE TABLE IF NOT EXISTS vending_current (
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  marker_id BIGINT NOT NULL,
  item_id TEXT NOT NULL,
  currency_id TEXT NOT NULL DEFAULT '',
  x DOUBLE PRECISION NOT NULL DEFAULT 0,
  y DOUBLE PRECISION NOT NULL DEFAULT 0,
  shop_name TEXT NOT NULL DEFAULT '',
  item_name TEXT NOT NULL DEFAULT '',
  currency_name TEXT NOT NULL DEFAULT '',
  quantity INTEGER NOT NULL DEFAULT 1,
  cost INTEGER NOT NULL DEFAULT 0,
  unit_price DOUBLE PRECISION NOT NULL,
  wholesale BOOLEAN NOT NULL DEFAULT FALSE,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (server_id, marker_id, item_id, currency_id)
);

CREATE TABLE IF NOT EXISTS timers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('furnace', 'mixer')),
  title TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  ready_at TIMESTAMPTZ NOT NULL,
  remind_before_min INTEGER NOT NULL DEFAULT 5,
  chat_id BIGINT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'cancelled')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS timers_pending_idx ON timers (status, ready_at);

CREATE TABLE IF NOT EXISTS telegram_links (
  chat_id BIGINT NOT NULL,
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (chat_id, server_id)
);

CREATE TABLE IF NOT EXISTS mixer_presets (
  server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  ready_minutes INTEGER NOT NULL DEFAULT 10,
  ingredients JSONB NOT NULL DEFAULT '[]',
  note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (server_id, id)
);
