/**
 * Lists made-up demo people with the card code and date of birth needed to test "Your data" and
 * "Change someone's choices". Only people screened by the demo health workers are listed, never anyone else.
 *
 *   npx tsx --env-file=.env.production src/scripts/list-demo-people.ts
 *   npx tsx --env-file=.env.production src/scripts/list-demo-people.ts --limit 50
 *   npx tsx --env-file=.env.production src/scripts/list-demo-people.ts --all --csv > demo-people.csv
 */
import { parseArgs } from 'node:util';
import { pool } from '../db.js';
import { decryptText } from '../lib/encryption.js';

const DEMO_DOMAIN = 'demo.ourdata.test';

async function main() {
  const { values } = parseArgs({
    options: {
      limit: { type: 'string', default: '20' },
      all: { type: 'boolean', default: false },
      csv: { type: 'boolean', default: false },
    },
    strict: true,
  });
  const limit = values.all ? null : Math.max(1, Number(values.limit) || 20);

  const { rows } = await pool.query<{
    card_code: string;
    date_of_birth: string;
    dob_estimated: boolean;
    first_name_enc: string;
    last_name_enc: string;
    sex: string;
    phc: string;
    planning: string | null;
    research: string | null;
    ai: string | null;
  }>(
    `SELECT DISTINCT ON (p.code)
            rc.code AS card_code, to_char(p.date_of_birth, 'YYYY-MM-DD') AS date_of_birth, p.dob_estimated,
            p.first_name_enc, p.last_name_enc, p.sex, l.name AS phc,
            (SELECT answer FROM governance.current_consents c WHERE c.person_code = p.code AND c.purpose = 'planning') AS planning,
            (SELECT answer FROM governance.current_consents c WHERE c.person_code = p.code AND c.purpose = 'research') AS research,
            (SELECT answer FROM governance.current_consents c WHERE c.person_code = p.code AND c.purpose = 'ai') AS ai
       FROM identity.persons p
       JOIN governance.receipt_codes rc ON rc.person_code = p.code
       JOIN core.locations l ON l.id = p.phc_id
      WHERE EXISTS (SELECT 1 FROM clinical.visits v JOIN core.users u ON u.id = v.worker_id
                     WHERE v.person_code = p.code AND u.email LIKE '%@' || $1)
      ORDER BY p.code, rc.created_at DESC`,
    [DEMO_DOMAIN],
  );

  const people = rows
    .sort((a, b) => a.phc.localeCompare(b.phc) || a.card_code.localeCompare(b.card_code))
    .slice(0, limit ?? undefined)
    .map((r) => ({
      code: r.card_code,
      dob: r.date_of_birth,
      name: `${decryptText(r.first_name_enc)} ${decryptText(r.last_name_enc)}`,
      sex: r.sex,
      phc: r.phc,
      planning: r.planning ?? '',
      research: r.research ?? '',
      ai: r.ai ?? '',
    }));

  if (values.csv) {
    console.log('card_code,date_of_birth,name,sex,phc,planning,research,ai');
    for (const p of people) console.log([p.code, p.dob, p.name, p.sex, p.phc, p.planning, p.research, p.ai].join(','));
    return;
  }

  console.log(`${people.length} of ${rows.length} demo people (made up, safe to use for testing):\n`);
  console.log('Card code   Date of birth  Name                      PHC          Current choices');
  for (const p of people) {
    console.log(`${p.code.padEnd(11)} ${p.dob.padEnd(14)} ${p.name.padEnd(25)} ${p.phc.padEnd(12)} planning ${p.planning || '-'}, research ${p.research || '-'}, ai ${p.ai || '-'}`);
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());