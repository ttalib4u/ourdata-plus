/**
 * Wipes EVERYTHING in the OurData+ database: people, visits, consents, staff, locations, requests,
 * the audit log, all of it. Then run the migrations to rebuild the empty tables, and seed:demo to refill.
 * The consent wording and questionnaires, with their translations, are first saved to content-backup.json,
 * and seed:demo puts them back.
 * Only for a TEST database. Never run this where real people's records are kept.
 *
 *   npx tsx --env-file=.env.production src/scripts/reset-db.ts --confirm
 *
 * You will be asked to type the database name before anything is deleted.
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { parseArgs } from 'node:util';
import { pool } from '../db.js';
import { BACKUP_FILE, describeBackup, exportContent, writeBackup } from './content-backup.js';

const SCHEMAS = ['clinical', 'governance', 'identity', 'core'];

async function main() {
  const { values } = parseArgs({ options: { confirm: { type: 'boolean', default: false } }, strict: true });

  const { rows } = await pool.query<{ db: string; host: string | null }>(
    'SELECT current_database() AS db, inet_server_addr()::text AS host',
  );
  const { db, host } = rows[0];
  const counts = await pool
    .query<{ people: number; users: number }>(
      `SELECT (SELECT count(*) FROM identity.persons)::int AS people, (SELECT count(*) FROM core.users)::int AS users`,
    )
    .then((r) => r.rows[0])
    .catch(() => null);

  console.log(`Database: ${db}${host ? ` on ${host}` : ''}`);
  if (counts) console.log(`It holds ${counts.people} people and ${counts.users} staff accounts.`);
  console.log('This deletes ALL OurData+ data and tables in it. It cannot be undone.');

  if (!values.confirm) {
    console.log('Run again with --confirm to continue.');
    return;
  }

  const rl = createInterface({ input: stdin, output: stdout });
  const typed = (await rl.question(`Type the database name (${db}) to delete everything: `)).trim();
  rl.close();
  if (typed !== db) {
    console.log('Name did not match. Nothing was deleted.');
    return;
  }

  // Save the wording first. If that fails, nothing is deleted.
  try {
    const backup = await exportContent(pool, db);
    writeBackup(backup);
    console.log(`Saved to ${BACKUP_FILE}: ${describeBackup(backup)}`);
  } catch (err) {
    if ((err as { code?: string }).code !== '42P01') throw err; // 42P01: tables not created yet, nothing to save
    console.log('No tables yet, so no wording to save.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const schema of SCHEMAS) await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await client.query('DROP TABLE IF EXISTS public.schema_migrations');
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  console.log('Everything deleted. Next: run the migrations, then seed:demo.');
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());