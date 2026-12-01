import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export async function createStore(env = process.env) {
  if (env.DATABASE_URL) {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: env.DATABASE_URL, max: 5 });
    await pool.query('CREATE TABLE IF NOT EXISTS river_rooms (code text primary key, rev integer not null, touched bigint not null, data jsonb not null)');
    return {
      async get(code) { return (await pool.query('SELECT data FROM river_rooms WHERE code=$1', [code])).rows[0]?.data; },
      async create(code, data) { return (await pool.query('INSERT INTO river_rooms VALUES ($1,1,$2,$3) ON CONFLICT DO NOTHING', [code, Date.now(), data])).rowCount > 0; },
      async update(code, rev, data) { return (await pool.query('UPDATE river_rooms SET rev=$3,touched=$4,data=$5 WHERE code=$1 AND rev=$2', [code, rev, rev+1, Date.now(), data])).rowCount > 0; },
      async clean(before) { await pool.query('DELETE FROM river_rooms WHERE touched<$1', [before]); },
      close: () => pool.end()
    };
  }
  const { DatabaseSync } = await import('node:sqlite');
  const file = env.SQLITE_PATH || 'data/rooms.sqlite';
  if (file !== ':memory:') mkdirSync(dirname(file), {recursive:true});
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS river_rooms (code TEXT PRIMARY KEY, rev INTEGER, touched INTEGER, data TEXT)');
  const get = db.prepare('SELECT data FROM river_rooms WHERE code=?');
  const create = db.prepare('INSERT OR IGNORE INTO river_rooms VALUES (?,1,?,?)');
  const update = db.prepare('UPDATE river_rooms SET rev=?, touched=?, data=? WHERE code=? AND rev=?');
  const del = db.prepare('DELETE FROM river_rooms WHERE touched<?');
  return {
    get(code) { const row = get.get(code); return row ? JSON.parse(row.data) : null; },
    create(code, data) { return create.run(code, Date.now(), JSON.stringify(data)).changes > 0; },
    update(code, rev, data) { return update.run(rev+1, Date.now(), JSON.stringify(data), code, rev).changes > 0; },
    clean(before) { del.run(before); }, close() { db.close(); }
  };
}
