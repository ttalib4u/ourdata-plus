/**
 * Fills a TEST database with made-up people, staff and data requests, so the whole
 * request journey can be tried end to end. Never run this on a database with real people.
 *
 *   npm run seed:demo -- --confirm
 *   npm run seed:demo -- --confirm --people 120
 *
 * Makes Kaduna > Kaduna North > Demo Ward > two demo communities, each with a demo PHC and made-up phone line.
 * Puts back the consent wording and questionnaires saved in content-backup.json by reset-db, if that file is there.
 * Otherwise publishes PHQ-9, GAD-7 and the starter consent wording if none is published yet.
 * Re-running adds no new staff or people (they already exist), only 6 fresh requests.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { parseArgs } from 'node:util';
import { pool, withTransaction } from '../db.js';
import { encryptText } from '../lib/encryption.js';
import { hashPassword } from '../lib/passwords.js';
import { generateReference, generateTrackingKey, hashTrackingKey, requestSchema, type RequestInput } from '../lib/requests.js';
import type { ToolDefinition } from '../lib/screening/definition.js';
import { storeVisit, type VisitPayload } from '../modules/sync/storeVisit.js';
import { generateProposalReference } from '../lib/benefits.js';
import { tallyVotes, type Seat } from '../lib/council.js';
import { STARTER_CONSENT } from '../lib/consent/content.js';
import { definitionSchema } from '../lib/screening/definition.js';
import { SEED_TOOLS } from '../lib/screening/seeds.js';
import { BACKUP_FILE, readBackup } from './content-backup.js';

const DEMO_DOMAIN = 'demo.ourdata.test';

/* ---------- Repeatable randomness, so every run looks alike ---------- */
let seed = 20261208;
function rand(): number {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
const chance = (p: number) => rand() < p;
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
const between = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));

const FEMALE = ['Aisha', 'Fatima', 'Hauwa', 'Zainab', 'Maryam', 'Hadiza', 'Amina', 'Rakiya', 'Grace', 'Esther', 'Ruth', 'Blessing', 'Halima', 'Saratu', 'Jummai'];
const MALE = ['Ibrahim', 'Musa', 'Abubakar', 'Usman', 'Sani', 'Yusuf', 'Aliyu', 'Bala', 'John', 'Daniel', 'Joseph', 'Samuel', 'Haruna', 'Garba', 'Danjuma'];
const SURNAMES = ['Abdullahi', 'Bello', 'Danladi', 'Garba', 'Ibrahim', 'Lawal', 'Mohammed', 'Sule', 'Yakubu', 'Audu', 'Gambo', 'Bawa', 'Kure', 'Tanko', 'Zakari'];

/* ---------- Arguments ---------- */
const { values } = parseArgs({
  options: { confirm: { type: 'boolean', default: false }, people: { type: 'string', default: '300' } },
  strict: true,
});
const PEOPLE = Math.max(10, Math.min(2000, Number(values.people) || 300));

/* ---------- Locations: Kaduna State and Kaduna North LGA are real; everything below them is made up ---------- */
const DEMO_PHCS = [
  { community: 'Demo Community A', phc: 'Demo PHC A', phone: '0800 000 0001' },
  { community: 'Demo Community B', phc: 'Demo PHC B', phone: '0800 000 0002' },
];

async function ensurePhcs(client: PoolClient): Promise<{ id: string; name: string; community: string }[]> {
  const add = async (level: string, parentId: string | null, name: string, phone: string | null = null) => {
    const found = await client.query<{ id: string }>(
      `SELECT id FROM core.locations WHERE level = $1 AND parent_id IS NOT DISTINCT FROM $2 AND lower(name) = lower($3)`,
      [level, parentId, name],
    );
    if (found.rows[0]) {
      if (phone) await client.query('UPDATE core.locations SET phone = $2 WHERE id = $1 AND phone IS NULL', [found.rows[0].id, phone]);
      return found.rows[0].id;
    }
    const made = await client.query<{ id: string }>(
      'INSERT INTO core.locations (level, parent_id, name, phone) VALUES ($1, $2, $3, $4) RETURNING id',
      [level, parentId, name, phone],
    );
    return made.rows[0].id;
  };
  const state = await add('state', null, 'Kaduna');
  const lga = await add('lga', state, 'Kaduna North');
  const ward = await add('ward', lga, 'Demo Ward');
  const out: { id: string; name: string; community: string }[] = [];
  for (const d of DEMO_PHCS) {
    const community = await add('community', ward, d.community);
    out.push({ id: await add('phc', community, d.phc, d.phone), name: d.phc, community: d.community });
  }
  return out;
}

/* ---------- Questionnaires and consent wording: restored from the backup, else published from the starters ---------- */
async function ensurePublished(client: PoolClient, ids: Map<string, string>) {
  const admin = ids.get('host.admin')!;
  const reviewer = ids.get('safety.board1')!;
  const done: string[] = [];
  const publish = (table: string, id: string, note: string) =>
    client.query(
      `UPDATE ${table} SET status = 'published', submitted_by = $2, submitted_at = now(), reviewed_by = $3, reviewed_at = now(),
              review_note = $4, published_by = $2, published_at = now(), updated_at = now()
        WHERE id = $1`,
      [id, admin, reviewer, note],
    );
  const addToolVersion = async (toolId: string, definition: unknown) =>
    (
      await client.query<{ id: string }>(
        `INSERT INTO core.tool_versions (tool_id, version, definition, created_by)
         VALUES ($1, (SELECT coalesce(max(version), 0) + 1 FROM core.tool_versions WHERE tool_id = $1), $2, $3) RETURNING id`,
        [toolId, definition, admin],
      )
    ).rows[0].id;
  const addConsentVersion = async (content: unknown) =>
    (
      await client.query<{ id: string }>(
        `INSERT INTO governance.consent_versions (version, content, created_by)
         VALUES ((SELECT coalesce(max(version), 0) + 1 FROM governance.consent_versions), $1, $2) RETURNING id`,
        [content, admin],
      )
    ).rows[0].id;
  const toolIdFor = async (code: string, name: string, description: string | null) => {
    const found = await client.query<{ id: string }>('SELECT id FROM core.screening_tools WHERE code = $1', [code]);
    if (found.rows[0]) return { id: found.rows[0].id, fresh: false };
    const made = await client.query<{ id: string }>(
      'INSERT INTO core.screening_tools (code, name, description, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
      [code, name, description, admin],
    );
    return { id: made.rows[0].id, fresh: true };
  };

  /* 1. Your own wording, saved before the reset. Only into an empty database, so nothing is overwritten. */
  const backup = readBackup();
  if (backup) {
    for (const t of backup.tools) {
      const tool = await toolIdFor(t.code, t.name, t.description);
      if (!tool.fresh) continue;
      if (t.published) await publish('core.tool_versions', await addToolVersion(tool.id, t.published), 'Restored from backup');
      if (t.draft) await addToolVersion(tool.id, t.draft); // stays a draft for the safety team to finish
      done.push(`${t.code} from ${BACKUP_FILE}`);
    }
    const anyConsent = await client.query('SELECT 1 FROM governance.consent_versions LIMIT 1');
    if (!anyConsent.rows.length && (backup.consent.published || backup.consent.draft)) {
      if (backup.consent.published) {
        await publish('governance.consent_versions', await addConsentVersion(backup.consent.published), 'Restored from backup');
      }
      if (backup.consent.draft) await addConsentVersion(backup.consent.draft);
      done.push(`consent wording from ${BACKUP_FILE}`);
    }
  }

  /* 2. Anything still not published: the starters, so the demo can run */
  for (const seed of SEED_TOOLS.filter((t) => ['PHQ9', 'GAD7'].includes(t.code))) {
    const tool = await toolIdFor(seed.code, seed.name, seed.description);
    const live = await client.query(`SELECT 1 FROM core.tool_versions WHERE tool_id = $1 AND status = 'published'`, [tool.id]);
    if (live.rows.length) continue;
    const draft = await client.query<{ id: string }>(
      `SELECT id FROM core.tool_versions WHERE tool_id = $1 AND status IN ('draft', 'submitted', 'approved')`,
      [tool.id],
    );
    await publish(
      'core.tool_versions',
      draft.rows[0]?.id ?? (await addToolVersion(tool.id, definitionSchema.parse(seed.definition))),
      'Approved for the demo',
    );
    done.push(`${seed.code} ${draft.rows[0] ? 'draft' : 'starter'}`);
  }
  const consent = await client.query(`SELECT 1 FROM governance.consent_versions WHERE status = 'published'`);
  if (!consent.rows.length) {
    const draft = await client.query<{ id: string }>(
      `SELECT id FROM governance.consent_versions WHERE status IN ('draft', 'submitted', 'approved')`,
    );
    await publish('governance.consent_versions', draft.rows[0]?.id ?? (await addConsentVersion(STARTER_CONSENT)), 'Approved for the demo');
    done.push(`consent wording ${draft.rows[0] ? 'draft' : 'starter'}`);
  }
  return done;
}

/* ---------- Staff ---------- */
interface Staff {
  key: string;
  name: string;
  roles: string[];
  phc?: 0 | 1;
  seat?: 'youth' | 'lived_experience' | 'community' | 'facility_head' | 'host';
}
const STAFF: Staff[] = [
  { key: 'host.admin', name: 'Demo Host Admin', roles: ['host_admin'] },
  { key: 'supervisor', name: 'Demo Clinical Supervisor', roles: ['clinical_supervisor'] },
  { key: 'safety.board1', name: 'Demo Safety (PHC Board 1)', roles: ['safety_committee'] },
  { key: 'safety.board2', name: 'Demo Safety (PHC Board 2)', roles: ['safety_committee'] },
  { key: 'safety.hmis', name: 'Demo Safety (HMIS Officer)', roles: ['safety_committee'] },
  { key: 'head.a', name: 'Demo Facility Head A', roles: ['facility_head', 'council_member'], phc: 0, seat: 'facility_head' },
  { key: 'head.b', name: 'Demo Facility Head B', roles: ['facility_head', 'council_member'], phc: 1, seat: 'facility_head' },
  { key: 'council.youth1', name: 'Demo Council Youth 1', roles: ['council_member'], seat: 'youth' },
  { key: 'council.youth2', name: 'Demo Council Youth 2', roles: ['council_member'], seat: 'youth' },
  { key: 'council.lived1', name: 'Demo Council Lived Experience 1', roles: ['council_member'], seat: 'lived_experience' },
  { key: 'council.lived2', name: 'Demo Council Lived Experience 2', roles: ['council_member'], seat: 'lived_experience' },
  { key: 'council.member1', name: 'Demo Council Community 1', roles: ['council_member'], seat: 'community' },
  { key: 'council.member2', name: 'Demo Council Community 2', roles: ['council_member'], seat: 'community' },
  { key: 'council.host', name: 'Demo Council Host Rep', roles: ['council_member'], seat: 'host' },
  ...[1, 2, 3].map((n) => ({ key: `hw.a${n}`, name: `Demo Health Worker A${n}`, roles: ['health_worker'], phc: 0 as const })),
  ...[1, 2, 3].map((n) => ({ key: `hw.b${n}`, name: `Demo Health Worker B${n}`, roles: ['health_worker'], phc: 1 as const })),
];

async function ensureStaff(client: PoolClient, phcIds: string[], passwordHash: string) {
  const ids = new Map<string, string>();
  let created = 0;
  for (const s of STAFF) {
    const email = `${s.key}@${DEMO_DOMAIN}`;
    const found = await client.query<{ id: string }>('SELECT id FROM core.users WHERE lower(email) = $1', [email]);
    let id = found.rows[0]?.id;
    if (!id) {
      const made = await client.query<{ id: string }>(
        `INSERT INTO core.users (email, full_name, password_hash, must_change_password, phc_id)
         VALUES ($1, $2, $3, false, $4) RETURNING id`,
        [email, s.name, passwordHash, s.phc === undefined ? null : phcIds[s.phc]],
      );
      id = made.rows[0].id;
      for (const role of s.roles) {
        await client.query('INSERT INTO core.user_roles (user_id, role) VALUES ($1, $2)', [id, role]);
      }
      created++;
    }
    if (s.seat) {
      await client.query(
        'INSERT INTO governance.council_seats (user_id, seat) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING',
        [id, s.seat],
      );
    }
    ids.set(s.key, id);
  }
  return { ids, created };
}

async function ensureDevice(client: PoolClient, userId: string): Promise<string> {
  const found = await client.query<{ id: string }>(
    `SELECT id FROM core.devices WHERE user_id = $1 AND label = 'Demo phone' AND revoked_at IS NULL`,
    [userId],
  );
  if (found.rows[0]) return found.rows[0].id;
  const made = await client.query<{ id: string }>(
    `INSERT INTO core.devices (user_id, label, recovery_secret_enc) VALUES ($1, 'Demo phone', $2) RETURNING id`,
    [userId, encryptText(randomBytes(32).toString('base64url'))],
  );
  return made.rows[0].id;
}

/* ---------- Screening answers that look like a real clinic ---------- */
function answersFor(def: ToolDefinition, severity: number, selfHarm: boolean): Record<string, number> {
  const answers: Record<string, number> = {};
  const harmItems = new Set(
    def.riskRules.flatMap((r) => (r.when.source === 'answer' ? [r.when.questionId] : [])),
  );
  for (const q of def.questions) {
    const options = def.optionSets.find((o) => o.id === q.optionSetId)!.options.map((o) => o.value).sort((a, b) => a - b);
    if (harmItems.has(q.id)) {
      answers[q.id] = selfHarm ? options[Math.min(options.length - 1, between(1, 2))] : options[0];
      continue;
    }
    // severity 0 = mostly "not at all" … 3 = mostly "nearly every day"
    const centre = [0.3, 1.0, 1.8, 2.5][severity];
    const index = Math.max(0, Math.min(options.length - 1, Math.round(centre + (rand() - 0.5) * 1.6)));
    answers[q.id] = options[index];
  }
  return answers;
}

const iso = (d: Date) => d.toISOString();
const addMinutes = (d: Date, m: number) => new Date(d.getTime() + m * 60_000);

/* ---------- Requests: one of each kind of review outcome ---------- */
function demoRequests(phcIds: string[]): { label: string; input: RequestInput }[] {
  const declarations = {
    dataSharingAgreement: true,
    noReidentification: true,
    deleteAtEnd: true,
    shareFindings: true,
    accurate: true,
  } as const;
  const today = new Date();
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const monthsAgo = (m: number) => ymd(new Date(today.getFullYear(), today.getMonth() - m, 1));
  const yearAhead = ymd(new Date(today.getFullYear() + 1, today.getMonth(), today.getDate()));
  const yesterday = ymd(new Date(today.getTime() - 86_400_000));

  const raw = [
    {
      label: 'Clean research request: should pass every check',
      input: {
        orgName: 'Demo University Department of Psychiatry',
        orgType: 'university',
        contactName: 'Dr Demo Researcher',
        contactEmail: 'researcher@demo-university.test',
        country: 'Nigeria',
        title: 'How common is depression among adults using primary care?',
        purpose: 'research',
        summary: 'We want to know how many adults visiting the two health centres show signs of depression, so the state can plan counselling services.',
        description: 'A cross-sectional analysis of PHQ-9 scores and severity bands by age group and sex. Only counts are needed. Results will be shared at town hall meetings and in a short report for each PHC.',
        commercial: false,
        accessType: 'aggregate',
        data: { tools: ['PHQ9'], fields: ['scores', 'severity', 'age_band', 'sex'], phcIds: [], periodFrom: monthsAgo(7), periodTo: ymd(today) },
        durationMonths: 6,
        benefits: 'A plain-language report for each PHC, a presentation at a town hall meeting in each community, and training for health workers on reading screening results.',
        feeNaira: 150000,
        ethics: { status: 'approved', committee: 'Demo State Health Research Ethics Committee', reference: 'DEMO/HREC/2026/014', expiresOn: yearAhead },
        crossBorder: { leavesNigeria: false },
        declarations,
      },
    },
    {
      label: 'Service planning by government: should pass, no ethics needed',
      input: {
        orgName: 'Demo State Primary Health Care Board',
        orgType: 'government',
        contactName: 'Demo Planning Officer',
        contactEmail: 'planning@demo-phcboard.test',
        country: 'Nigeria',
        title: 'Planning counselling staff for 2027',
        purpose: 'planning',
        summary: 'We need monthly counts of people with moderate or severe scores at each PHC to decide how many counsellors to post next year.',
        description: 'Monthly counts by severity band, per PHC, for PHQ-9 and GAD-7. No individual records. Used only for staffing and budget planning.',
        commercial: false,
        accessType: 'aggregate',
        data: { tools: ['PHQ9', 'GAD7'], fields: ['severity', 'phc', 'visit_month'], phcIds: [], periodFrom: monthsAgo(7), periodTo: ymd(today) },
        durationMonths: 3,
        benefits: 'Counselling staff posted to the PHCs with the most need, and the staffing plan shared with the community council.',
        ethics: { status: 'not_required' },
        crossBorder: { leavesNigeria: false },
        declarations,
      },
    },
    {
      label: 'Approved statistics: the system runs the analyses itself',
      input: {
        orgName: 'Demo Institute of Public Health',
        orgType: 'university',
        contactName: 'Dr Demo Epidemiologist',
        contactEmail: 'epi@demo-institute.test',
        country: 'Nigeria',
        title: 'Who is most affected by depression and anxiety?',
        purpose: 'research',
        summary: 'We want to know whether depression and anxiety scores differ by age group and sex, and how closely the two are linked.',
        description: 'Average scores and severity rates by age group and sex, the difference between women and men, a linear regression of score on age group and sex, and the correlation between PHQ-9 and GAD-7. The system runs these; we receive only the results.',
        commercial: false,
        accessType: 'statistics',
        data: {
          tools: ['PHQ9', 'GAD7'],
          fields: ['scores', 'severity', 'age_band', 'sex'],
          phcIds: [],
          periodFrom: monthsAgo(7),
          periodTo: ymd(today),
          analyses: ['average_score', 'severity_rates', 'group_difference', 'regression', 'correlation'],
        },
        durationMonths: 6,
        benefits: 'A plain-language summary for each community, presented at the town hall, and the results shared with both PHCs.',
        ethics: { status: 'approved', committee: 'Demo State Health Research Ethics Committee', reference: 'DEMO/HREC/2026/021', expiresOn: yearAhead },
        crossBorder: { leavesNigeria: false },
        declarations,
      },
    },
    {
      label: 'Synthetic data for building a tool: nobody in it is real',
      input: {
        orgName: 'Demo Civic Tech Lab',
        orgType: 'ngo',
        contactName: 'Demo Software Lead',
        contactEmail: 'dev@demo-civictech.test',
        country: 'Nigeria',
        title: 'Testing a screening follow-up app',
        purpose: 'ai',
        summary: 'We are building an app that reminds health workers about follow-up visits, and need realistic test data that contains no real people.',
        description: 'Synthetic PHQ-9 and GAD-7 records with age group, sex, scores, severity and answers to each question, to test our software and its alerts. No conclusions about real people will be drawn from it.',
        commercial: false,
        accessType: 'synthetic',
        data: {
          tools: ['PHQ9', 'GAD7'],
          fields: ['scores', 'severity', 'item_answers', 'age_band', 'sex'],
          phcIds: [],
          periodFrom: monthsAgo(7),
          periodTo: ymd(today),
        },
        durationMonths: 12,
        benefits: 'The finished app offered free to both PHCs, and training for their health workers.',
        ethics: { status: 'not_required' },
        crossBorder: { leavesNigeria: false },
        declarations,
      },
    },
    {
      label: 'Commercial AI extract going abroad: many flags, likely to be stopped',
      input: {
        orgName: 'Demo HealthAI Ltd',
        orgType: 'company',
        contactName: 'Demo Product Manager',
        contactEmail: 'pm@demo-healthai.test',
        country: 'United Kingdom',
        title: 'Training a mood prediction model',
        purpose: 'ai',
        summary: 'We want individual answers to train a model that predicts depression from a few questions, to sell to clinics in West Africa.',
        description: 'Record-level answers to every PHQ-9 and GAD-7 question, with age group, sex, PHC and month. Data would be processed on our cloud servers in London.',
        commercial: true,
        accessType: 'extract',
        data: {
          tools: ['PHQ9', 'GAD7'],
          fields: ['item_answers', 'scores', 'severity', 'age_band', 'sex', 'phc', 'visit_month'],
          phcIds: [],
          periodFrom: monthsAgo(7),
          periodTo: ymd(today),
        },
        durationMonths: 24,
        benefits: 'Free use of the finished tool for the two PHCs for one year.',
        feeNaira: 2000000,
        ethics: { status: 'pending', committee: 'Demo Private Ethics Board' },
        crossBorder: { leavesNigeria: true, destination: 'United Kingdom', safeguards: 'Standard contractual clauses and encryption at rest on our cloud provider.' },
        declarations,
      },
    },
    {
      label: 'Too narrow: one PHC, one day, too few people',
      input: {
        orgName: 'Demo NGO for Community Health',
        orgType: 'ngo',
        contactName: 'Demo Programme Officer',
        contactEmail: 'programmes@demo-ngo.test',
        country: 'Nigeria',
        title: 'Anxiety on a single outreach day',
        purpose: 'research',
        summary: 'We want to see anxiety scores from people screened on one outreach day at one health centre.',
        description: 'GAD-7 scores for a single day at one PHC, to compare with our own outreach records.',
        commercial: false,
        accessType: 'aggregate',
        data: { tools: ['GAD7'], fields: ['scores'], phcIds: [phcIds[0]], periodFrom: yesterday, periodTo: yesterday },
        durationMonths: 2,
        benefits: 'A short summary shared with the facility head.',
        ethics: { status: 'approved', committee: 'Demo NGO Ethics Panel', reference: 'DEMO/NGO/007', expiresOn: yearAhead },
        crossBorder: { leavesNigeria: false },
        declarations,
      },
    },
  ];
  return raw.map((r) => ({ label: r.label, input: requestSchema.parse(r.input) }));
}

async function insertRequest(client: PoolClient, input: RequestInput) {
  const trackingKey = generateTrackingKey();
  const reference = generateReference();
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO governance.data_requests
       (reference, tracking_key_hash, org_name, org_type, contact_name, contact_email, contact_phone, country,
        title, purpose, summary, description, commercial, access_type, data_elements, duration_months,
        benefits, fee_naira, ethics, cross_border, declarations)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
     RETURNING id`,
    [
      reference,
      hashTrackingKey(trackingKey),
      input.orgName,
      input.orgType,
      input.contactName,
      input.contactEmail,
      input.contactPhone || null,
      input.country,
      input.title,
      input.purpose,
      input.summary,
      input.description,
      input.commercial,
      input.accessType,
      input.data,
      input.durationMonths,
      input.benefits,
      input.feeNaira ?? null,
      input.ethics,
      input.crossBorder,
      input.declarations,
    ],
  );
  await client.query(
    `INSERT INTO governance.request_events (request_id, event, status_to, public_message)
     VALUES ($1, 'submitted', 'submitted', $2)`,
    [
      rows[0].id,
      'Request received. The PHC safety committee checks it against the law, ethics and people’s consent choices, then the community council decides.',
    ],
  );
  return { reference, trackingKey };
}

/* ---------- Main ---------- */
async function main() {
  if (!values.confirm) {
    console.log('This adds MADE-UP people and staff to the database in DATABASE_URL.');
    console.log('Only use it on a test database. Run again with --confirm to continue.');
    return;
  }


  const password = `Demo-${randomBytes(6).toString('base64url')}`;
  const passwordHash = await hashPassword(password);

  const setup = await withTransaction(async (client) => {
    const phcs = await ensurePhcs(client);
    const staff = await ensureStaff(client, phcs.map((p) => p.id), passwordHash);
    const workers: { id: string; deviceId: string; phc: number }[] = [];
    for (const s of STAFF.filter((x) => x.roles.includes('health_worker'))) {
      const id = staff.ids.get(s.key)!;
      workers.push({ id, deviceId: await ensureDevice(client, id), phc: s.phc! });
    }
    const published = await ensurePublished(client, staff.ids);
    return { phcs, staff, workers, published };
  });

  // Everything the phone needs is published now
  const { rows: tools } = await pool.query<{ id: string; code: string; definition: ToolDefinition }>(
    `SELECT DISTINCT ON (t.code) v.id, t.code, v.definition
       FROM core.tool_versions v JOIN core.screening_tools t ON t.id = v.tool_id
      WHERE v.status = 'published' AND t.code IN ('PHQ9', 'GAD7')
      ORDER BY t.code, v.version DESC`,
  );
  const { rows: consentRows } = await pool.query<{ id: string }>(
    `SELECT id FROM governance.consent_versions WHERE status = 'published' ORDER BY version DESC LIMIT 1`,
  );
  const phq = tools.find((t) => t.code === 'PHQ9')!;
  const gad = tools.find((t) => t.code === 'GAD7')!;
  const consentVersionId = consentRows[0].id;

  if (setup.published.length) console.log(`Published: ${setup.published.join(', ')}`);
  console.log(`PHCs: ${setup.phcs.map((p) => p.name).join(' and ')}`);
  console.log(`Staff: ${setup.staff.created} created, ${STAFF.length - setup.staff.created} already there`);

  /* People and visits, only once */
  const { rows: existing } = await pool.query<{ n: string }>(
    'SELECT count(*) AS n FROM clinical.visits WHERE worker_id = ANY($1::uuid[])',
    [setup.workers.map((w) => w.id)],
  );
  if (Number(existing[0].n) > 0) {
    console.log(`People: ${existing[0].n} demo visits already exist, none added`);
  } else {
    const start = Date.now() - 200 * 86_400_000;
    let referrals = 0;
    for (let i = 0; i < PEOPLE; i++) {
      const worker = setup.workers[i % setup.workers.length];
      const phc = setup.phcs[worker.phc];
      const female = chance(0.62);
      const age = chance(0.7) ? between(18, 45) : between(46, 78);
      const visitStart = new Date(start + Math.floor(rand() * 199 * 86_400_000));
      visitStart.setUTCHours(between(7, 14), between(0, 59), 0, 0);
      const dob = new Date(visitStart.getTime() - (age * 365.25 + between(10, 300)) * 86_400_000);

      const severity = (() => {
        const r = rand();
        return r < 0.55 ? 0 : r < 0.8 ? 1 : r < 0.94 ? 2 : 3;
      })();
      const selfHarm = severity >= 2 && chance(0.18);

      const kadchma = chance(0.85);
      const answered = (offset: number, answer: boolean) => ({
        answer: (answer ? 'yes' : 'no') as 'yes' | 'no',
        at: iso(addMinutes(visitStart, offset)),
        consentVersionId,
        language: 'ha' as const,
      });

      const payload: VisitPayload = {
        localId: randomUUID(),
        createdAt: iso(visitStart),
        screenedAt: iso(addMinutes(visitStart, 18)),
        completedAt: iso(addMinutes(visitStart, 20)),
        status: 'screened',
        language: chance(0.75) ? 'ha' : 'en',
        consentMethod: chance(0.7) ? 'read_aloud' : 'self_read',
        phcId: phc.id,
        workerId: worker.id,
        deviceId: worker.deviceId,
        person: {
          dateOfBirth: dob.toISOString().slice(0, 10),
          dobEstimated: chance(0.3),
          firstName: pick(female ? FEMALE : MALE),
          middleName: chance(0.4) ? pick(female ? FEMALE : MALE) : '',
          lastName: pick(SURNAMES),
          sex: female ? 'female' : 'male',
          phone: chance(0.8) ? `0800000${String(between(0, 9999)).padStart(4, '0')}` : '',
          address: `Demo address ${between(1, 200)}`,
          community: phc.community,
        },
        consents: {
          care: answered(2, true),
          kadchma: answered(3, kadchma),
          planning: answered(4, chance(0.82)),
          research: answered(5, chance(0.62)),
          ai: answered(6, chance(0.35)),
        },
        identity: kadchma ? { type: 'nin', number: `000${String(i).padStart(8, '0')}` } : undefined,
        screening: {
          results: [
            { versionId: phq.id, answers: answersFor(phq.definition, severity, selfHarm), complete: true, completedAt: iso(addMinutes(visitStart, 12)) },
            { versionId: gad.id, answers: answersFor(gad.definition, Math.max(0, severity - (chance(0.5) ? 1 : 0)), false), complete: true, completedAt: iso(addMinutes(visitStart, 18)) },
          ],
        },
      };

      const fakeReq = { user: { id: worker.id, roles: ['health_worker'], mustChangePassword: false }, ip: '127.0.0.1' } as unknown as Request;
      await withTransaction(async (client) => {
        await storeVisit(client, fakeReq, { deviceId: worker.deviceId, phcId: phc.id }, payload);
        // A few people later change their mind about research, as they can with their receipt.
        if (chance(0.05)) {
          const { rows } = await client.query<{ person_code: string }>(
            'SELECT person_code FROM clinical.visits WHERE local_id = $1',
            [payload.localId],
          );
          await client.query(
            `INSERT INTO governance.consents (person_code, purpose, answer, consent_version_id, language, method, source, answered_at, recorded_by)
             VALUES ($1, 'research', 'no', $2, 'ha', NULL, 'health_worker', $3, $4)`,
            [rows[0].person_code, consentVersionId, iso(addMinutes(visitStart, 60 * 24 * between(3, 20))), worker.id],
          );
        }
      });
      if (selfHarm || severity === 3) referrals++;
      if ((i + 1) % 25 === 0 || i + 1 === PEOPLE) process.stdout.write(`\rPeople: ${i + 1} of ${PEOPLE} added`);
    }
    console.log(`\nReferrals: about ${referrals} raised from risky answers`);
  }
  /* Follow-ups for recent visits, booked the way the app suggests them. Only once. */
  const workerIds = setup.workers.map((w) => w.id);
  const { rows: fuExisting } = await pool.query<{ n: string }>(
    `SELECT count(*) AS n FROM clinical.follow_ups f JOIN clinical.visits v ON v.id = f.from_visit_id
      WHERE v.worker_id = ANY($1::uuid[])`,
    [workerIds],
  );
  if (Number(fuExisting[0].n) > 0) {
    console.log(`Follow-ups: ${fuExisting[0].n} demo follow-ups already exist, none added`);
  } else {
    const { rowCount } = await pool.query(
      `INSERT INTO clinical.follow_ups (local_id, person_code, phc_id, from_visit_id, due_on, reason, created_by)
       SELECT gen_random_uuid(), x.person_code, x.phc_id, x.id,
              (x.completed_at AT TIME ZONE 'Africa/Lagos')::date
                + CASE x.reason WHEN 'urgent_referral' THEN 7 WHEN 'mild' THEN 28 ELSE 14 END,
              x.reason, x.worker_id
         FROM (
           SELECT DISTINCT ON (v.person_code) v.id, v.person_code, v.phc_id, v.worker_id, v.completed_at,
                  CASE
                    WHEN r.level = 'urgent' THEN 'urgent_referral'
                    WHEN r.level = 'high' THEN 'high_referral'
                    WHEN EXISTS (SELECT 1 FROM clinical.screenings s WHERE s.visit_id = v.id
                                   AND s.band_id IN ('moderate', 'moderately_severe', 'severe')) THEN 'moderate'
                    WHEN EXISTS (SELECT 1 FROM clinical.screenings s WHERE s.visit_id = v.id AND s.band_id = 'mild') THEN 'mild'
                  END AS reason
             FROM clinical.visits v
             LEFT JOIN clinical.referrals r ON r.visit_id = v.id
            WHERE v.worker_id = ANY($1::uuid[]) AND v.completed_at > now() - interval '45 days'
            ORDER BY v.person_code, v.completed_at DESC
         ) x
        WHERE x.reason IS NOT NULL`,
      [workerIds],
    );
    console.log(`Follow-ups: ${rowCount} booked for people screened in the last 45 days`);
  }

  /* Benefit fund: a grant, an anonymous donation, one spending decision already paid out and one still open. Only once. */
  const { rows: benefitExisting } = await pool.query<{ n: string }>(
    `SELECT count(*) AS n FROM governance.benefit_income WHERE reference = 'DEMO-GRANT-1'`,
  );
  if (Number(benefitExisting[0].n) > 0) {
    console.log('Benefit fund: demo entries already exist, none added');
  } else {
    await withTransaction(async (client) => {
      const id = (key: string) => setup.staff.ids.get(key)!;
      const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
      await client.query(
        `INSERT INTO governance.benefit_income (kind, amount_naira, received_on, source, source_public, reference, note, recorded_by)
         VALUES ('grant', 400000, $1, 'Demo Health Foundation', true, 'DEMO-GRANT-1', 'Demo grant for the pilot', $3),
                ('donation', 25000, $2, 'Demo private donor', false, 'DEMO-DON-1', NULL, $3)`,
        [daysAgo(60), daysAgo(30), id('host.admin')],
      );

      const seated = STAFF.filter((s) => s.seat).map((s) => ({ id: id(s.key), seat: s.seat as Seat }));
      const propose = async (title: string, purpose: string, amount: number, phcId: string | null, beneficiary: string | null, by: string) => {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO governance.benefit_proposals (reference, title, purpose, amount_naira, phc_id, beneficiary, proposed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, now() - interval '20 days') RETURNING id`,
          [generateProposalReference(), title, purpose, amount, phcId, beneficiary, id(by)],
        );
        return rows[0].id;
      };
      const vote = (proposalId: string, memberId: string, v: 'approve' | 'decline') =>
        client.query(
          `INSERT INTO governance.benefit_votes (proposal_id, member_id, vote, entered_by) VALUES ($1, $2, $3, $2)`,
          [proposalId, memberId, v],
        );

      // Decided and paid: transport for referred people, for both PHCs
      const paid = await propose(
        'Transport for people referred to hospital',
        'Bus fares so people referred from either PHC can reach the general hospital for their appointments.',
        60000,
        null,
        'People referred for specialist care',
        'council.member1',
      );
      const ballots = seated.map((m, i) => ({ ...m, vote: (i === 2 ? 'decline' : 'approve') as 'approve' | 'decline' }));
      for (const b of ballots) await vote(paid, b.id, b.vote);
      const tally = tallyVotes(seated.length, ballots.map((b) => ({ seat: b.seat, vote: b.vote })));
      await client.query(
        `UPDATE governance.benefit_proposals
            SET status = 'paid', tally = $2, public_summary = $3, decided_by = $4, decided_at = now() - interval '14 days',
                paid_amount_naira = 58500, paid_on = $5, paid_reference = 'DEMO-OUT-1', paid_note = 'Fares for 39 trips', paid_by = $6
          WHERE id = $1`,
        [paid, tally, 'Approved to pay bus fares for referred people for three months.', id('head.b'), daysAgo(10), id('host.admin')],
      );

      // Still being voted on: training at PHC A, so PHC A's facility head does not vote
      const open = await propose(
        'Mental health first aid training',
        'Two days of mental health first aid training for 12 community volunteers who work with Demo PHC A.',
        120000,
        setup.phcs[0].id,
        'Community volunteers',
        'council.youth1',
      );
      for (const key of ['council.youth1', 'council.lived1', 'head.b']) await vote(open, id(key), 'approve');
    });
    console.log('Benefit fund: a grant, a donation, one paid decision and one open proposal added');
  }

  /* Fresh requests every run */
  const made = await withTransaction(async (client) => {
    const out: { label: string; reference: string; trackingKey: string }[] = [];
    for (const r of demoRequests(setup.phcs.map((p) => p.id))) {
      const request = await insertRequest(client, r.input);
      // Kept in plain text for the demo request list on the Track page (test mode only)
      await client.query(
        'INSERT INTO governance.demo_tracking_keys (reference, tracking_key, label) VALUES ($1, $2, $3)',
        [request.reference, request.trackingKey, r.label],
      );
      out.push({ label: r.label, ...request });
    }
    return out;
  });

  console.log('\nData requests (use these on the public Track page):');
  for (const r of made) console.log(`  ${r.reference}  key ${r.trackingKey}\n    ${r.label}`);

  if (setup.staff.created > 0) {
    console.log(`\nDemo staff sign in with  <name>@${DEMO_DOMAIN}  and password:  ${password}`);
    console.log('  safety.board1, safety.board2, safety.hmis   safety committee');
    console.log('  host.admin                                  host admin');
    console.log('  head.a, head.b, council.youth1 …            council (next step)');
    console.log('  supervisor                                  clinical supervisor (referrals)');
    console.log('  hw.a1 … hw.b3                               health workers');
    console.log('This password is shown only now. Save it somewhere safe.');
  } else {
    console.log(`\nDemo staff already existed, so their password is unchanged.`);
  }
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());