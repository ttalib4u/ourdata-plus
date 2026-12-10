/*
 * "Your data" on the public site: with the code on their card and their date of birth, a person sees their
 * sharing choices and the approved uses that could include their answers, and can change their choices.
 */
import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { choiceWording, currentChoices, findByCode, possibleUses, publishedConsent, saveChoices } from '../../lib/choices.js';
import { LANGUAGES } from '../../lib/screening/definition.js';

export const publicMyDataRouter = Router();

const limit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  validate: { trustProxy: false },
  message: { error: 'too_many_requests', message: 'Too many tries from this connection. Wait 15 minutes and try again.' },
});

const who = z.object({
  code: z.string().trim().min(8, 'Enter the code on your card').max(20),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter your date of birth'),
});

const answer = z.enum(['yes', 'no']).optional();
const changeSchema = who.extend({
  language: z.enum(LANGUAGES).default('en'),
  changes: z.object({ planning: answer, research: answer, ai: answer }),
});

async function phcOf(personCode: string) {
  const { rows } = await pool.query<{ name: string; phone: string | null }>(
    `SELECT l.name, l.phone FROM identity.persons p JOIN core.locations l ON l.id = p.phc_id WHERE p.code = $1`,
    [personCode],
  );
  return rows[0] ?? null;
}

async function view(personCode: string) {
  const consent = await publishedConsent();
  const [choices, uses, phc] = await Promise.all([currentChoices(personCode), possibleUses(personCode), phcOf(personCode)]);
  return { choices, uses, phc, wording: choiceWording(consent.content) };
}

publicMyDataRouter.post('/my-data', limit, async (req: Request, res: Response) => {
  const input = who.parse(req.body);
  const { personCode } = await findByCode(req, input.code, input.dateOfBirth, 'self_service');
  res.setHeader('Cache-Control', 'no-store');
  res.json(await view(personCode));
});

publicMyDataRouter.post('/my-data/choices', limit, async (req: Request, res: Response) => {
  const input = changeSchema.parse(req.body);
  const { personCode } = await findByCode(req, input.code, input.dateOfBirth, 'self_service');
  const changed = await withTransaction((client) =>
    saveChoices(client, req, { personCode, changes: input.changes, source: 'self_service', language: input.language, recordedBy: null }),
  );
  res.setHeader('Cache-Control', 'no-store');
  res.json({ changed, ...(await view(personCode)) });
});