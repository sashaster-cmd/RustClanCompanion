import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, closePool } from './pool';
import { config } from '../config';
import { hashPassword } from '../auth/password';

const here = path.dirname(fileURLToPath(import.meta.url));

export async function migrate(): Promise<{ adminCreated: boolean }> {
  const schema = fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');
  await pool.query(schema);

  // Если в .env заданы ADMIN_USERNAME/ADMIN_PASSWORD — создаём первого админа.
  const { rows } = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
  let adminCreated = false;
  if (rows[0]?.count === '0' && config.adminUsername && config.adminPassword) {
    await pool.query(
      `INSERT INTO users (username, password_hash, display_name, role)
       VALUES ($1, $2, $3, 'admin')
       ON CONFLICT (username) DO NOTHING`,
      [config.adminUsername.toLowerCase(), hashPassword(config.adminPassword), config.adminUsername],
    );
    adminCreated = true;
  }
  return { adminCreated };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  migrate()
    .then((res) => {
      console.log(`[migrate] схема применена${res.adminCreated ? ', первый админ создан из .env' : ''}`);
      return closePool();
    })
    .catch((error) => {
      console.error('[migrate] ошибка:', error);
      process.exitCode = 1;
      return closePool();
    });
}
