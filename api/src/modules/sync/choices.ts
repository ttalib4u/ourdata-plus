/*
 * Changing a person's sharing choices from the health worker app: in person at the PHC, or after they called
 * or texted the PHC line with the code on their card and their date of birth.
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { pool, withTransaction } from '../../db.js';
import { choiceWording, currentChoices, findByCode, publishedConsent, saveChoices } from '../../lib/choices.js';
import { requireActiveDevice } from '../../lib/devices.js';
import { decryptText } from '../../lib/encryption.js';
import { LANGUAGES } from '../../lib/screening/definition.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const syncChoicesRouter = Router();

syncChoicesRouter.use(requireAuth(), requireRole('health_worker'));

const who = z.object({
  code: z.string().trim().min(8, 'Enter the code on their card').max(20),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter their date of birth'),
});

const answer = z.enum(['yes', 'no']).optional();
const changeSchema = who.extend({
  source: z.enum(['health_worker', 'phone_line']),
  language: z.enum(LANGUAGES).default('en'),
  changes: z.object({ planning: answer, research: answer, ai: answer }),
});

/** First name and the initial of the last name: enough to confirm who you are talking to. */
async function shortName(personCode: string) {
  const { rows } = await pool.query<{ first_name_enc: string; last_name_enc: string; name: string | null }>(
    `SELECT p.first_name_enc, p.last_name_enc, l.name
       FROM identity.persons p LEFT JOIN core.locations l ON l.id = p.phc_id WHERE p.code = $1`,
    [personCode],
  );
  const p = rows[0];
  return { name: `${decryptText(p.first_name_enc)} ${decryptText(p.last_name_enc).slice(0, 1)}.`, phc: p.name };
}

async function view(personCode: string) {
  const consent = await publishedConsent();
  return { person: await shortName(personCode), choices: await currentChoices(personCode), wording: choiceWording(consent.content) };
}

syncChoicesRouter.post('/choices/lookup', async (req: Request, res: Response) => {
  await requireActiveDevice(req);
  const input = who.parse(req.body);
  const { personCode } = await findByCode(req, input.code, input.dateOfBirth, 'health_worker');
  res.json(await view(personCode));
});

syncChoicesRouter.post('/choices', async (req: Request, res: Response) => {
  await requireActiveDevice(req);
  const input = changeSchema.parse(req.body);
  const { personCode } = await findByCode(req, input.code, input.dateOfBirth, 'health_worker');
  const changed = await withTransaction((client) =>
    saveChoices(client, req, {
      personCode,
      changes: input.changes,
      source: input.source,
      language: input.language,
      recordedBy: req.user!.id,
    }),
  );
  res.json({ changed, ...(await view(personCode)) });
});