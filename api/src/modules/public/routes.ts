import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { buildCountTables, effectiveStatus, logAccess, tablesToCsv, type GrantScope, type StoredGrantStatus } from '../../lib/access.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import {
  generateReference,
  generateTrackingKey,
  hashTrackingKey,
  REFERENCE_PATTERN,
  requestSchema,
  trackingKeyMatches,
  type RequestStatus,
} from '../../lib/requests.js';

export const publicRouter = Router();

const limitMessage = (message: string) => ({ error: 'too_many_requests', message });

const submitLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: limitMessage('Too many requests from this connection. Try again in an hour.'),
});

const trackLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: limitMessage('Too many attempts. Wait 15 minutes and try again.'),
});

/* What a requester can choose from: published questionnaires and active PHCs */
publicRouter.get('/options', async (_req: Request, res: Response) => {
  const { rows: tools } = await pool.query<{ code: string; name: string }>(
    `SELECT t.code, t.name
       FROM core.screening_tools t
      WHERE EXISTS (SELECT 1 FROM core.tool_versions v WHERE v.tool_id = t.id AND v.status = 'published')
      ORDER BY t.name`,
  );
  const { rows: phcs } = await pool.query<{ id: string; name: string; lga: string; state: string }>(
    `SELECT p.id, p.name, l.name AS lga, s.name AS state
       FROM core.locations p
       JOIN core.locations c ON c.id = p.parent_id
       JOIN core.locations w ON w.id = c.parent_id
       JOIN core.locations l ON l.id = w.parent_id
       JOIN core.locations s ON s.id = l.parent_id
      WHERE p.level = 'phc' AND p.is_active
      ORDER BY s.name, l.name, p.name`,
  );
  res.json({ tools, phcs });
});

/* Submit a data request */
publicRouter.post('/requests', submitLimit, async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  // A hidden field people never see; automated spam fills it in.
  if (typeof body.website === 'string' && body.website.trim() !== '') {
    throw new HttpError(400, 'invalid_request', 'This request could not be accepted');
  }

  const input = requestSchema.parse(body);

  const { rows: tools } = await pool.query<{ code: string }>(
    'SELECT code FROM core.screening_tools WHERE code = ANY($1::text[])',
    [input.data.tools],
  );
  if (tools.length !== new Set(input.data.tools).size) {
    throw new HttpError(400, 'unknown_tool', 'One of the chosen questionnaires does not exist');
  }
  if (input.data.phcIds.length > 0) {
    const { rows: phcs } = await pool.query<{ id: string }>(
      `SELECT id FROM core.locations WHERE level = 'phc' AND id = ANY($1::uuid[])`,
      [input.data.phcIds],
    );
    if (phcs.length !== new Set(input.data.phcIds).size) {
      throw new HttpError(400, 'unknown_phc', 'One of the chosen PHCs does not exist');
    }
  }

  const trackingKey = generateTrackingKey();

  const result = await withTransaction(async (client) => {
    let created: { id: string; reference: string } | undefined;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      const reference = generateReference();
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO governance.data_requests
           (reference, tracking_key_hash, org_name, org_type, contact_name, contact_email, contact_phone, country,
            title, purpose, summary, description, commercial, access_type, data_elements, duration_months,
            benefits, fee_naira, ethics, cross_border, declarations)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
         ON CONFLICT (reference) DO NOTHING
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
      if (rows[0]) created = { id: rows[0].id, reference };
    }
    if (!created) throw new Error('Could not create a unique reference');

    await client.query(
      `INSERT INTO governance.request_events (request_id, event, status_to, public_message)
       VALUES ($1, 'submitted', 'submitted', $2)`,
      [
        created.id,
        'Request received. The PHC safety committee checks it against the law, ethics and people’s consent choices, then the community council decides.',
      ],
    );
    await audit(
      req,
      {
        action: 'data_request.submitted',
        entityType: 'data_request',
        entityId: created.id,
        actorUserId: null,
        details: { reference: created.reference, purpose: input.purpose, accessType: input.accessType },
      },
      client,
    );
    return created;
  });

  res.status(201).json({ reference: result.reference, trackingKey });
});

/* Check a request's progress with its reference and private key */
const trackSchema = z.object({
  reference: z.string().trim().toUpperCase().regex(REFERENCE_PATTERN, 'Check the reference, for example DR-7KQ2M9'),
  trackingKey: z.string().trim().min(10, 'Enter the private tracking key').max(40),
});

publicRouter.post('/requests/track', trackLimit, async (req: Request, res: Response) => {
  const input = trackSchema.parse(req.body);

  const { rows } = await pool.query<{
    id: string;
    reference: string;
    tracking_key_hash: string;
    title: string;
    org_name: string;
    purpose: string;
    access_type: string;
    status: RequestStatus;
    submitted_at: Date;
    updated_at: Date;
  }>(
    `SELECT id, reference, tracking_key_hash, title, org_name, purpose, access_type, status, submitted_at, updated_at
       FROM governance.data_requests WHERE reference = $1`,
    [input.reference],
  );
  const found = rows[0];
  if (!found || !trackingKeyMatches(input.trackingKey, found.tracking_key_hash)) {
    throw new HttpError(404, 'not_found', 'No request matches that reference and key');
  }

  const { rows: events } = await pool.query<{ created_at: Date; status_to: string | null; public_message: string }>(
    `SELECT created_at, status_to, public_message
       FROM governance.request_events
      WHERE request_id = $1 AND public_message IS NOT NULL
      ORDER BY created_at`,
    [found.id],
  );

  res.json({
    request: {
      reference: found.reference,
      title: found.title,
      orgName: found.org_name,
      purpose: found.purpose,
      accessType: found.access_type,
      status: found.status,
      submittedAt: found.submitted_at,
      updatedAt: found.updated_at,
    },
    events: events.map((e) => ({ at: e.created_at, status: e.status_to, message: e.public_message })),
    access: await publicGrant(found.id),
  });
});

/* ---------- Access for the requester ---------- */

interface PublicGrantRow {
  id: string;
  status: StoredGrantStatus;
  access_type: string;
  purpose: string;
  scope: GrantScope;
  conditions: string | null;
  starts_at: Date | null;
  ends_at: Date | null;
  ended_reason: string | null;
  fee_naira: number;
  paid: boolean;
}

async function grantFor(requestId: string): Promise<PublicGrantRow | null> {
  const { rows } = await pool.query<PublicGrantRow>(
    `SELECT id, status, access_type, purpose, scope, conditions, starts_at, ends_at, ended_reason,
            fee_naira, payment IS NOT NULL AS paid
       FROM governance.access_grants WHERE request_id = $1`,
    [requestId],
  );
  return rows[0] ?? null;
}

async function publicGrant(requestId: string) {
  const g = await grantFor(requestId);
  if (!g) return null;
  const status = effectiveStatus(g.status, g.ends_at);
  return {
    status,
    accessType: g.access_type,
    conditions: g.conditions,
    startsAt: g.starts_at,
    endsAt: g.ends_at,
    endedReason: g.ended_reason,
    feeNaira: g.fee_naira,
    paid: g.paid,
    canDownloadTables: status === 'active' && g.access_type === 'aggregate',
  };
}

/** Finds the request by reference and private key, or refuses without saying which was wrong. */
async function requestByKey(reference: string, trackingKey: string) {
  const { rows } = await pool.query<{ id: string; reference: string; title: string; tracking_key_hash: string }>(
    'SELECT id, reference, title, tracking_key_hash FROM governance.data_requests WHERE reference = $1',
    [reference],
  );
  const found = rows[0];
  if (!found || !trackingKeyMatches(trackingKey, found.tracking_key_hash)) {
    throw new HttpError(404, 'not_found', 'No request matches that reference and key');
  }
  return found;
}

/* Counts-only access: the requester downloads their tables as CSV. Every download is logged. */
publicRouter.post('/requests/data', trackLimit, async (req: Request, res: Response) => {
  const input = trackSchema.parse(req.body);
  const found = await requestByKey(input.reference, input.trackingKey);
  const g = await grantFor(found.id);
  if (!g) throw new HttpError(404, 'no_access', 'This request has no approved access');

  const status = effectiveStatus(g.status, g.ends_at);
  if (status === 'awaiting_agreement') throw new HttpError(409, 'not_started', 'Access starts once the data sharing agreement is signed');
  if (status === 'awaiting_payment') throw new HttpError(409, 'not_paid', 'Access starts once the fee is received');
  if (status !== 'active') throw new HttpError(410, 'ended', 'This access has ended');
  if (g.access_type !== 'aggregate') throw new HttpError(409, 'wrong_type', 'This access is not delivered as downloadable tables');

  const tables = await buildCountTables(pool, g.purpose, g.scope);
  await logAccess(pool, req, {
    grantId: g.id,
    action: 'tables_downloaded',
    actorId: null,
    actorLabel: 'requester',
    details: { rows: tables.rows.length, suppressedCells: tables.suppressedCells },
  });

  const csv = tablesToCsv(tables, [
    `OurData+ counts for ${found.reference}: ${found.title}`,
    `Generated ${new Date().toISOString()}. Access ends ${g.ends_at?.toISOString().slice(0, 10)}.`,
    `Only people who agreed to this use are counted. Cells under ${tables.minPeople} people are shown as <${tables.minPeople}.`,
    ...(g.conditions ? [`Conditions: ${g.conditions.replace(/\s+/g, ' ')}`] : []),
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${found.reference}-counts.csv"`);
  res.send(csv);
});

/* Reply when the reviewers ask for more information */
const replySchema = trackSchema.extend({
  message: z.string().trim().min(10, 'Write your reply in at least 10 characters').max(3000),
});

publicRouter.post('/requests/reply', trackLimit, async (req: Request, res: Response) => {
  const input = replySchema.parse(req.body);

  const { rows } = await pool.query<{ id: string; status: RequestStatus; tracking_key_hash: string }>(
    'SELECT id, status, tracking_key_hash FROM governance.data_requests WHERE reference = $1',
    [input.reference],
  );
  const found = rows[0];
  if (!found || !trackingKeyMatches(input.trackingKey, found.tracking_key_hash)) {
    throw new HttpError(404, 'not_found', 'No request matches that reference and key');
  }
  if (found.status !== 'needs_info') {
    throw new HttpError(409, 'wrong_status', 'This request is not waiting for a reply');
  }

  await withTransaction(async (client) => {
    await client.query(`UPDATE governance.data_requests SET status = 'under_review', updated_at = now() WHERE id = $1`, [found.id]);
    await client.query(
      `INSERT INTO governance.request_events (request_id, event, status_to, public_message)
       VALUES ($1, 'requester_replied', 'under_review', $2)`,
      [found.id, `Your reply: ${input.message}`],
    );
    await audit(
      req,
      { action: 'data_request.requester_replied', entityType: 'data_request', entityId: found.id, actorUserId: null, details: {} },
      client,
    );
  });

  res.json({ status: 'under_review' });
});

/* Every decision, published without anyone's name */
publicRouter.get('/decisions', async (_req: Request, res: Response) => {
  const { rows } = await pool.query<{
    reference: string;
    title: string;
    org_name: string;
    purpose: string;
    access_type: string;
    decided_by: 'council' | 'safety_committee';
    outcome: 'approved' | 'declined' | 'stopped';
    decided_at: Date;
    tally: Record<string, unknown> | null;
    conditions: string | null;
    summary: string;
    fee_naira: number | null;
    grant_status: StoredGrantStatus | null;
    ends_at: Date | null;
    uses: string | null;
  }>(
    `SELECT r.reference, r.title, r.org_name, r.purpose, r.access_type,
            'council' AS decided_by, d.outcome, d.decided_at, d.tally, d.conditions, d.public_summary AS summary,
            d.fee_naira, g.status AS grant_status, g.ends_at,
            (SELECT count(*) FROM governance.access_log a WHERE a.grant_id = g.id AND a.actor_label = 'requester') AS uses
       FROM governance.council_decisions d
       JOIN governance.data_requests r ON r.id = d.request_id
       LEFT JOIN governance.access_grants g ON g.request_id = r.id
     UNION ALL
     SELECT r.reference, r.title, r.org_name, r.purpose, r.access_type,
            'safety_committee', 'stopped', e.created_at, NULL, NULL, e.public_message, NULL, NULL, NULL, NULL
       FROM governance.request_events e
       JOIN governance.data_requests r ON r.id = e.request_id
      WHERE e.event = 'stopped'
     ORDER BY decided_at DESC
     LIMIT 200`,
  );

  res.json({
    decisions: rows.map((d) => ({
      reference: d.reference,
      title: d.title,
      orgName: d.org_name,
      purpose: d.purpose,
      accessType: d.access_type,
      decidedBy: d.decided_by,
      outcome: d.outcome,
      decidedAt: d.decided_at,
      votes: d.tally
        ? {
            approved: Number(d.tally.approve) + Number(d.tally.approveWithConditions),
            declined: Number(d.tally.decline),
            steppedBack: Number(d.tally.recused),
            didNotVote: Number(d.tally.notVoted),
          }
        : null,
      conditions: d.conditions,
      summary: d.summary,
      feeNaira: d.fee_naira,
      access: d.grant_status
        ? { status: effectiveStatus(d.grant_status, d.ends_at), endsAt: d.ends_at, uses: Number(d.uses) }
        : null,
    })),
  });
});