/*
 * Changing sharing choices without SMS or USSD. A person is found by the code on their card and their date of
 * birth, on the public site or through a health worker. Repeated wrong dates of birth lock that code for a day,
 * so a date of birth cannot be guessed. Every change is a new consent row; nothing is overwritten.
 */
import type { Request } from 'express';
import type { PoolClient } from 'pg';
import { pool } from '../db.js';
import { audit } from './audit.js';
import type { ConsentContent } from './consent/content.js';
import { HttpError } from './errors.js';
import type { Language } from './screening/definition.js';

/** The choices a person can change themselves. Care and insurance enrolment are changed at the PHC. */
export const CHANGEABLE = ['planning', 'research', 'ai'] as const;
export type ChangeablePurpose = (typeof CHANGEABLE)[number];

export type ChoiceSource = 'self_service' | 'health_worker' | 'phone_line';

export const MAX_FAILED_TRIES = 5;
const LOCK_HOURS = 24;

/** Accepts "fr df hzkr", "FRDFHZKR" or "FRDF-HZKR" and gives "FRDF-HZKR". */
export function normaliseCode(input: string): string {
  const c = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  return c.length === 8 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

const NOT_FOUND = 'No record matches that card code and date of birth. Check both, or ask at your PHC.';

/** The person with this card code and date of birth. Throws the same message whichever one is wrong. */
export async function findByCode(
  req: Request,
  rawCode: string,
  dateOfBirth: string,
  channel: 'self_service' | 'health_worker',
): Promise<{ personCode: string; code: string }> {
  const code = normaliseCode(rawCode);
  const { rows: tries } = await pool.query<{ n: number }>(
    // Counted per channel, so guessing on the website cannot block a health worker from helping
    `SELECT count(*)::int AS n FROM governance.choice_attempts
      WHERE code = $1 AND channel = $3 AND NOT ok AND created_at > now() - make_interval(hours => $2)`,
    [code, LOCK_HOURS, channel],
  );
  if (tries[0].n >= MAX_FAILED_TRIES) {
    throw new HttpError(
      429,
      'locked',
      channel === 'self_service'
        ? 'Too many wrong tries for this card code. For your safety it is locked here for a day. A health worker can still help: ask at your PHC or call its line.'
        : 'Too many wrong tries for this card code from health workers. It is locked for a day. Ask your supervisor.',
    );
  }

  const { rows } = await pool.query<{ person_code: string }>(
    `SELECT rc.person_code
       FROM governance.receipt_codes rc JOIN identity.persons p ON p.code = rc.person_code
      WHERE rc.code = $1 AND p.date_of_birth = $2::date`,
    [code, dateOfBirth],
  );
  const ok = rows.length > 0;
  await pool.query(`INSERT INTO governance.choice_attempts (code, ok, channel, ip_address) VALUES ($1, $2, $3, $4)`, [
    code,
    ok,
    channel,
    req.ip ?? null,
  ]);
  if (!ok) throw new HttpError(404, 'not_found', NOT_FOUND);
  return { personCode: rows[0].person_code, code };
}

export interface Choice {
  purpose: ChangeablePurpose;
  answer: 'yes' | 'no' | null;
  since: string | null;
}

export async function currentChoices(personCode: string, db: PoolClient | typeof pool = pool): Promise<Choice[]> {
  const { rows } = await db.query<{ purpose: ChangeablePurpose; answer: 'yes' | 'no'; answered_at: Date }>(
    `SELECT purpose, answer, answered_at FROM governance.current_consents
      WHERE person_code = $1 AND purpose = ANY($2::text[])`,
    [personCode, CHANGEABLE],
  );
  return CHANGEABLE.map((purpose) => {
    const r = rows.find((x) => x.purpose === purpose);
    return { purpose, answer: r?.answer ?? null, since: r ? r.answered_at.toISOString() : null };
  });
}

export interface DataUse {
  reference: string;
  title: string;
  organisation: string;
  purpose: string;
  accessType: string;
  from: string;
  until: string | null;
  status: string;
}

/**
 * Approved uses that could include this person's answers: access was opened for a purpose they said yes to
 * at the time, and covers a PHC, period and questionnaire from one of their visits.
 */
export async function possibleUses(personCode: string): Promise<DataUse[]> {
  const { rows } = await pool.query<{
    reference: string;
    title: string;
    org_name: string;
    purpose: string;
    access_type: string;
    starts_at: Date;
    ends_at: Date | null;
    status: string;
  }>(
    `SELECT r.reference, r.title, r.org_name, g.purpose, g.access_type, g.starts_at, g.ends_at,
            CASE WHEN g.status = 'active' AND g.ends_at <= now() THEN 'expired' ELSE g.status END AS status
       FROM governance.access_grants g
       JOIN governance.data_requests r ON r.id = g.request_id
      WHERE g.starts_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM clinical.visits v JOIN clinical.screenings s ON s.visit_id = v.id
           WHERE v.person_code = $1
             AND (v.completed_at AT TIME ZONE 'Africa/Lagos')::date BETWEEN (g.scope->>'periodFrom')::date AND (g.scope->>'periodTo')::date
             AND (jsonb_array_length(g.scope->'phcIds') = 0 OR g.scope->'phcIds' ? v.phc_id::text)
             AND g.scope->'tools' ? s.tool_code)
        AND (SELECT c.answer FROM governance.consents c
              WHERE c.person_code = $1 AND c.purpose = g.purpose AND c.answered_at <= g.starts_at
              ORDER BY c.answered_at DESC, c.id DESC LIMIT 1) = 'yes'
      ORDER BY g.starts_at DESC`,
    [personCode],
  );
  return rows.map((r) => ({
    reference: r.reference,
    title: r.title,
    organisation: r.org_name,
    purpose: r.purpose,
    accessType: r.access_type,
    from: r.starts_at.toISOString(),
    until: r.ends_at ? r.ends_at.toISOString() : null,
    status: r.status,
  }));
}

export interface PublishedConsent {
  id: string;
  content: ConsentContent;
}

export async function publishedConsent(): Promise<PublishedConsent> {
  const { rows } = await pool.query<PublishedConsent>(`SELECT id, content FROM governance.consent_versions WHERE status = 'published'`);
  if (!rows[0]) throw new HttpError(503, 'no_consent', 'Consent wording is not published yet. Ask at your PHC.');
  return rows[0];
}

/** The wording a person reads before choosing, in their language where it has been translated. */
export function choiceWording(content: ConsentContent) {
  return {
    languages: content.languages,
    sections: Object.fromEntries(CHANGEABLE.map((p) => [p, content.sections[p]])),
    withdrawal: content.withdrawal,
  };
}

/** Records the changes that differ from the current answers. Returns the purposes that changed. */
export async function saveChoices(
  client: PoolClient,
  req: Request,
  args: {
    personCode: string;
    changes: Partial<Record<ChangeablePurpose, 'yes' | 'no'>>;
    source: ChoiceSource;
    language: Language;
    recordedBy: string | null;
  },
): Promise<ChangeablePurpose[]> {
  const consent = await publishedConsent();
  if (!consent.content.languages.includes(args.language)) {
    throw new HttpError(400, 'language', 'That language is not available for the consent wording');
  }
  const current = await currentChoices(args.personCode, client);
  const changed: ChangeablePurpose[] = [];
  for (const purpose of CHANGEABLE) {
    const answer = args.changes[purpose];
    if (!answer || current.find((c) => c.purpose === purpose)?.answer === answer) continue;
    await client.query(
      `INSERT INTO governance.consents (person_code, purpose, answer, consent_version_id, language, source, answered_at, recorded_by)
       VALUES ($1, $2, $3, $4, $5, $6, now(), $7)`,
      [args.personCode, purpose, answer, consent.id, args.language, args.source, args.recordedBy],
    );
    changed.push(purpose);
  }
  if (changed.length) {
    await audit(
      req,
      {
        action: 'consent.changed',
        entityType: 'person',
        entityId: args.personCode,
        actorUserId: args.recordedBy,
        details: { source: args.source, changes: Object.fromEntries(changed.map((p) => [p, args.changes[p]])) },
      },
      client,
    );
  }
  return changed;
}