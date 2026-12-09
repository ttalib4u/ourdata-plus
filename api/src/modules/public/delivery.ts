/* Requester side of delivery: approved statistics, anonymised extracts, and confirming deletion. */
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { effectiveStatus, logAccess, type GrantScope, type StoredGrantStatus } from '../../lib/access.js';
import { audit } from '../../lib/audit.js';
import { buildExtract, extractToCsv } from '../../lib/delivery.js';
import { HttpError } from '../../lib/errors.js';
import { REFERENCE_PATTERN, trackingKeyMatches } from '../../lib/requests.js';
import { runStatistics, statisticsToCsv } from '../../lib/statistics.js';
import { buildSynthetic } from '../../lib/synthetic.js';

export const publicDeliveryRouter = Router();

const limit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: { error: 'too_many_requests', message: 'Too many attempts. Wait 15 minutes and try again.' },
});

const credsSchema = z.object({
  reference: z.string().trim().toUpperCase().regex(REFERENCE_PATTERN, 'Check the reference, for example DR-7KQ2M9'),
  trackingKey: z.string().trim().min(10, 'Enter the private tracking key').max(40),
});

interface Found {
  requestId: string;
  reference: string;
  title: string;
  grant: {
    id: string;
    status: ReturnType<typeof effectiveStatus>;
    accessType: string;
    purpose: string;
    scope: GrantScope & { analyses?: string[] };
    endsAt: Date | null;
    conditions: string | null;
  };
}

/** The request and its grant, if the private key matches. */
async function findGrant(reference: string, trackingKey: string): Promise<Found> {
  const { rows } = await pool.query<{
    request_id: string;
    reference: string;
    title: string;
    tracking_key_hash: string;
    grant_id: string | null;
    status: StoredGrantStatus | null;
    access_type: string | null;
    purpose: string | null;
    scope: GrantScope | null;
    ends_at: Date | null;
    conditions: string | null;
  }>(
    `SELECT r.id AS request_id, r.reference, r.title, r.tracking_key_hash,
            g.id AS grant_id, g.status, g.access_type, g.purpose, g.scope, g.ends_at, g.conditions
       FROM governance.data_requests r
       LEFT JOIN governance.access_grants g ON g.request_id = r.id
      WHERE r.reference = $1`,
    [reference],
  );
  const r = rows[0];
  if (!r || !trackingKeyMatches(trackingKey, r.tracking_key_hash)) {
    throw new HttpError(404, 'not_found', 'No request matches that reference and key');
  }
  if (!r.grant_id || !r.status) throw new HttpError(404, 'no_access', 'This request has no approved access');
  return {
    requestId: r.request_id,
    reference: r.reference,
    title: r.title,
    grant: {
      id: r.grant_id,
      status: effectiveStatus(r.status, r.ends_at),
      accessType: r.access_type!,
      purpose: r.purpose!,
      scope: r.scope!,
      endsAt: r.ends_at,
      conditions: r.conditions,
    },
  };
}

function requireActive(f: Found) {
  if (f.grant.status === 'awaiting_agreement') throw new HttpError(409, 'not_started', 'Access starts once the data sharing agreement is signed');
  if (f.grant.status === 'awaiting_payment') throw new HttpError(409, 'not_paid', 'Access starts once the fee is received');
  if (f.grant.status !== 'active') throw new HttpError(410, 'ended', 'This access has ended');
}

/* Download the approved statistics. The system runs every analysis now, from current consent. Logged. */
publicDeliveryRouter.post('/requests/statistics', limit, async (req: Request, res: Response) => {
  const creds = credsSchema.parse(req.body);
  const f = await findGrant(creds.reference, creds.trackingKey);
  requireActive(f);
  if (f.grant.accessType !== 'statistics') throw new HttpError(409, 'wrong_type', 'This access is not approved statistics');

  const sections = await runStatistics(pool, f.grant.purpose, f.grant.scope);
  await logAccess(pool, req, {
    grantId: f.grant.id,
    action: 'statistics_downloaded',
    actorId: null,
    actorLabel: 'requester',
    details: { analyses: sections.map((s) => s.analysis) },
  });

  const csv = statisticsToCsv(sections, [
    `OurData+ approved statistics for ${f.reference}: ${f.title}`,
    `Generated ${new Date().toISOString()}. Access ends ${f.grant.endsAt?.toISOString().slice(0, 10)}.`,
    'Only people who agreed to this use are included. Figures about fewer than 5 people are hidden.',
    ...(f.grant.conditions ? [`Conditions: ${f.grant.conditions.replace(/\s+/g, ' ')}`] : []),
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${f.reference}-statistics.csv"`);
  res.send(csv);
});

/* Download the synthetic data. The same grant always gives the same file. Logged. */
publicDeliveryRouter.post('/requests/synthetic', limit, async (req: Request, res: Response) => {
  const creds = credsSchema.parse(req.body);
  const f = await findGrant(creds.reference, creds.trackingKey);
  requireActive(f);
  if (f.grant.accessType !== 'synthetic') throw new HttpError(409, 'wrong_type', 'This access is not synthetic data');

  const synthetic = await buildSynthetic(pool, f.grant.id, f.grant.purpose, f.grant.scope);
  await logAccess(pool, req, {
    grantId: f.grant.id,
    action: 'synthetic_downloaded',
    actorId: null,
    actorLabel: 'requester',
    details: { rows: synthetic.rows.length },
  });

  const csv = extractToCsv({ ...synthetic, people: 0 }, [
    `OurData+ SYNTHETIC data for ${f.reference}: ${f.title}`,
    'Every record in this file is made up. Nobody in it is a real person.',
    'It copies overall patterns only, so do not use it for real conclusions: use counts, statistics or an extract for those.',
    `Generated ${new Date().toISOString()}. Access ends ${f.grant.endsAt?.toISOString().slice(0, 10)}.`,
    ...(f.grant.conditions ? [`Conditions: ${f.grant.conditions.replace(/\s+/g, ' ')}`] : []),
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${f.reference}-synthetic.csv"`);
  res.send(csv);
});

/* Download the anonymised extract. Logged with how many rows and people it held. */
publicDeliveryRouter.post('/requests/extract', limit, async (req: Request, res: Response) => {
  const creds = credsSchema.parse(req.body);
  const f = await findGrant(creds.reference, creds.trackingKey);
  requireActive(f);
  if (f.grant.accessType !== 'extract') throw new HttpError(409, 'wrong_type', 'This access is not an extract');

  const extract = await buildExtract(pool, f.grant.id, f.grant.purpose, f.grant.scope);
  await logAccess(pool, req, {
    grantId: f.grant.id,
    action: 'extract_downloaded',
    actorId: null,
    actorLabel: 'requester',
    details: { rows: extract.rows.length, people: extract.people },
  });

  const csv = extractToCsv(extract, [
    `OurData+ anonymised extract for ${f.reference}: ${f.title}`,
    `Generated ${new Date().toISOString()}. Access ends ${f.grant.endsAt?.toISOString().slice(0, 10)}.`,
    'record_id is a code made only for this request. It cannot be linked to any other extract.',
    'Under your agreement you must never try to identify anyone, and you must delete this file when access ends.',
    ...(f.grant.conditions ? [`Conditions: ${f.grant.conditions.replace(/\s+/g, ' ')}`] : []),
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${f.reference}-extract.csv"`);
  res.send(csv);
});

/* The requester confirms they have deleted every copy. This closes the access for good. */
const deletionSchema = credsSchema.extend({
  confirmedBy: z.string().trim().min(3, 'Give your name and role').max(200),
  confirm: z.literal(true, { message: 'Tick the box to confirm' }),
});

publicDeliveryRouter.post('/requests/confirm-deletion', limit, async (req: Request, res: Response) => {
  const input = deletionSchema.parse(req.body);
  const f = await findGrant(input.reference, input.trackingKey);
  if (f.grant.accessType !== 'extract') throw new HttpError(409, 'wrong_type', 'Only extracts need a deletion confirmation');
  if (f.grant.status !== 'active' && f.grant.status !== 'expired') {
    throw new HttpError(409, 'wrong_status', 'There is nothing to confirm for this access');
  }

  const today = new Date().toISOString().slice(0, 10);
  await withTransaction(async (client) => {
    await client.query(
      `UPDATE governance.access_grants SET status = 'closed', ended_reason = $2, updated_at = now() WHERE id = $1`,
      [f.grant.id, `Deletion of every copy confirmed by ${input.confirmedBy} on ${today}.`],
    );
    await logAccess(client, req, {
      grantId: f.grant.id,
      action: 'deletion_confirmed',
      actorId: null,
      actorLabel: 'requester',
      details: { confirmedBy: input.confirmedBy },
    });
    await client.query(
      `INSERT INTO governance.request_events (request_id, event, status_to, public_message)
       VALUES ($1, 'deletion_confirmed', 'closed', $2)`,
      [f.requestId, `You confirmed that every copy of the extract has been deleted (${input.confirmedBy}, ${today}). Access is closed.`],
    );
    await client.query(`UPDATE governance.data_requests SET status = 'closed', updated_at = now() WHERE id = $1`, [f.requestId]);
    await audit(req, { action: 'access.deletion_confirmed', entityType: 'access_grant', entityId: f.grant.id, actorUserId: null }, client);
  });
  res.json({ status: 'closed' });
});