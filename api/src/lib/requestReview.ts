import type { PoolClient } from 'pg';
import { REQUEST_STATUSES, type RequestStatus } from './requests.js';

export const REVIEW_ROLES = ['system_admin', 'host_admin', 'safety_committee'] as const;

export const CHECK_KEYS = ['lawful_basis', 'ethics', 'cross_border', 'minimisation', 'consent_match', 'clinical_safety'] as const;
export type CheckKey = (typeof CHECK_KEYS)[number];

export const CHECK_RESULTS = ['pass', 'concern', 'fail'] as const;

export const STOP_GROUNDS = ['legal', 'ethics', 'data_protection', 'clinical_safety'] as const;
export type StopGround = (typeof STOP_GROUNDS)[number];
export const STOP_GROUND_WORDS: Record<StopGround, string> = {
  legal: 'legal',
  ethics: 'ethics',
  data_protection: 'data protection',
  clinical_safety: 'clinical safety',
};

/** Below this many people, nothing is shared. */
export const MIN_PEOPLE = 5;

export const VIEWS = {
  review: ['submitted', 'needs_info', 'under_review'],
  council: ['with_council'],
  closed: ['approved', 'declined', 'withdrawn', 'closed'],
} as const satisfies Record<string, readonly RequestStatus[]>;
export type RequestView = keyof typeof VIEWS;

/* Sending to the council or stopping is not an action: it happens when enough committee members decide (see council.ts). */
export const REVIEW_ACTIONS = ['start_review', 'ask_info', 'resume', 'withdraw', 'note'] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

const RULES: Record<ReviewAction, { roles: readonly string[]; from: readonly RequestStatus[] }> = {
  start_review: { roles: REVIEW_ROLES, from: ['submitted'] },
  ask_info: { roles: REVIEW_ROLES, from: ['submitted', 'under_review'] },
  resume: { roles: REVIEW_ROLES, from: ['needs_info'] },
  withdraw: { roles: ['system_admin', 'host_admin'], from: ['submitted', 'needs_info', 'under_review', 'with_council'] },
  note: { roles: REVIEW_ROLES, from: REQUEST_STATUSES },
};
export function allowedActions(roles: readonly string[], status: RequestStatus): ReviewAction[] {
  return REVIEW_ACTIONS.filter(
    (a) => RULES[a].from.includes(status) && RULES[a].roles.some((role) => roles.includes(role)),
  );
}

export function canRecordChecks(roles: readonly string[], status: RequestStatus): boolean {
  return roles.includes('safety_committee') && status === 'under_review';
}

export interface ReviewableRequest {
  purpose: 'planning' | 'research' | 'ai';
  commercial: boolean;
  accessType: 'aggregate' | 'statistics' | 'synthetic' | 'extract';
  data: { tools: string[]; fields: string[]; phcIds: string[]; periodFrom: string; periodTo: string; analyses?: string[] };
  durationMonths: number;
  ethics: { status: 'approved' | 'pending' | 'not_required'; committee?: string; reference?: string; expiresOn?: string };
  crossBorder: { leavesNigeria: boolean; destination?: string; safeguards?: string };
}

export interface ConsentMatch {
  screened: number;
  eligible: number;
  byPhc: { phcId: string; name: string; screened: number; eligible: number }[];
}

export interface Flag {
  check: CheckKey;
  level: 'info' | 'attention' | 'problem';
  message: string;
}

const PURPOSE_WORDS = { planning: 'community planning', research: 'approved research', ai: 'AI use' } as const;

function addMonths(date: Date, months: number): string {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate())).toISOString().slice(0, 10);
}

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

/** Automatic flags shown beside each check. They inform the committee; they never decide. */
export function computeFlags(r: ReviewableRequest, match: ConsentMatch, today = new Date()): Flag[] {
  const flags: Flag[] = [];
  const add = (check: CheckKey, level: Flag['level'], message: string) => flags.push({ check, level, message });
  const todayIso = today.toISOString().slice(0, 10);
  const accessEnd = addMonths(today, r.durationMonths);

  add(
    'lawful_basis',
    'info',
    `The lawful basis is each person’s own consent to ${PURPOSE_WORDS[r.purpose]}. Only people whose current choice allows it are counted.`,
  );
  if (r.accessType === 'extract') {
    add('lawful_basis', 'attention', 'Anonymised extract: the requester would hold a copy. A signed data sharing agreement is needed before release.');
  }
  if (r.accessType === 'synthetic') {
    add(
      'lawful_basis',
      'info',
      'Synthetic data: made-up records with the same overall patterns. Nobody in them is real, and it is built only from summaries of groups of at least 10. Real conclusions still need counts, statistics or an extract.',
    );
  }
  if (r.accessType === 'statistics') {
    add(
      'lawful_basis',
      'info',
      `Approved statistics: the system runs ${r.data.analyses?.length ?? 0} chosen analyses itself. No records leave, and any figure about fewer than ${MIN_PEOPLE} people is hidden.`,
    );
  }
  if (r.commercial) {
    add('lawful_basis', 'attention', 'Commercial project. Check the consent wording covers it, and make sure the council knows.');
  }

  const e = r.ethics;
  if (e.status === 'approved') {
    add(
      'ethics',
      'info',
      `Approved by ${e.committee || 'an unnamed committee'}${e.reference ? `, reference ${e.reference}` : ''}. Ask for the approval letter and check it matches this project.`,
    );
    if (!e.expiresOn) add('ethics', 'attention', 'No expiry date was given for the approval.');
    else if (e.expiresOn < todayIso) add('ethics', 'problem', `The approval expired on ${e.expiresOn}.`);
    else if (e.expiresOn < accessEnd) {
      add('ethics', 'attention', `The approval expires on ${e.expiresOn}, before access would end (around ${accessEnd} if approved today).`);
    }
  } else if (e.status === 'pending') {
    add('ethics', r.purpose === 'planning' ? 'attention' : 'problem', `Ethics approval is still pending with ${e.committee || 'a committee'}.`);
  } else if (r.accessType === 'synthetic') {
    add('ethics', 'attention', 'No ethics approval. Synthetic data holds no real people, so it may not be needed. Check the stated purpose.');
  } else if (r.purpose !== 'planning') {
    add('ethics', 'problem', 'No ethics approval, but research and AI almost always need it.');
  } else {
    add('ethics', 'info', 'Service planning: the requester says ethics approval is not needed.');
  }

  if (r.crossBorder.leavesNigeria) {
    add(
      'cross_border',
      'attention',
      `Data would leave Nigeria for ${r.crossBorder.destination || 'an unnamed country'}. Check the transfer meets the Nigeria Data Protection Act. Safeguards given: ${r.crossBorder.safeguards || 'none'}`,
    );
  } else {
    add('cross_border', 'info', 'Data stays in Nigeria.');
  }

  const before = flags.length;
  if (r.data.fields.includes('item_answers')) {
    add('minimisation', 'attention', 'Asks for answers to individual questions, not just scores. Check this is really needed.');
  }
  if (r.data.fields.length >= 5) add('minimisation', 'attention', `Asks for ${r.data.fields.length} kinds of data. Check each one is needed.`);
  if (r.durationMonths > 12) add('minimisation', 'attention', `Access for ${r.durationMonths} months. Most projects need 12 or fewer.`);
  if (flags.length === before) add('minimisation', 'info', 'The data asked for looks proportionate to the purpose.');

  if (match.eligible < MIN_PEOPLE) {
    add(
      'consent_match',
      'problem',
      `Only ${people(match.eligible)} in scope agreed to ${PURPOSE_WORDS[r.purpose]}. Below ${MIN_PEOPLE}, nothing can be shared safely.`,
    );
  } else {
    add('consent_match', 'info', `${match.eligible} of ${people(match.screened)} screened in scope agreed to ${PURPOSE_WORDS[r.purpose]}.`);
  }
  for (const phc of match.byPhc) {
    if (phc.eligible > 0 && phc.eligible < MIN_PEOPLE) {
      add('consent_match', 'attention', `Fewer than ${MIN_PEOPLE} people at ${phc.name}: results for it must be combined with another PHC or hidden.`);
    }
  }

  add('clinical_safety', 'info', 'Consider whether the project or its findings could stigmatise the communities or harm anyone who took part.');
  return flags;
}

//* The one place the review reads clinical tables. If your column names differ, adjust here. */
const SCOPE = `
  SELECT DISTINCT v.person_code, v.phc_id
    FROM clinical.visits v
    JOIN clinical.screenings s ON s.visit_id = v.id
   WHERE s.tool_code = ANY($1::text[])
     AND v.completed_at >= $2::date
     AND v.completed_at < $3::date + 1
     AND (cardinality($4::uuid[]) = 0 OR v.phc_id = ANY($4::uuid[]))`;

export async function consentMatch(client: PoolClient, r: ReviewableRequest): Promise<ConsentMatch> {
  const params = [r.data.tools, r.data.periodFrom, r.data.periodTo, r.data.phcIds, r.purpose];

  const { rows: byPhc } = await client.query<{ phc_id: string; name: string; screened: string; eligible: string }>(
    `WITH scope AS (${SCOPE})
     SELECT sc.phc_id, p.name,
            count(DISTINCT sc.person_code) AS screened,
            count(DISTINCT sc.person_code) FILTER (WHERE cc.answer = 'yes') AS eligible
       FROM scope sc
       JOIN core.locations p ON p.id = sc.phc_id
       LEFT JOIN governance.current_consents cc ON cc.person_code = sc.person_code AND cc.purpose = $5
      GROUP BY sc.phc_id, p.name
      ORDER BY p.name`,
    params,
  );

  const { rows: totals } = await client.query<{ screened: string; eligible: string }>(
    `WITH scope AS (${SCOPE})
     SELECT count(DISTINCT sc.person_code) AS screened,
            count(DISTINCT sc.person_code) FILTER (WHERE cc.answer = 'yes') AS eligible
       FROM scope sc
       LEFT JOIN governance.current_consents cc ON cc.person_code = sc.person_code AND cc.purpose = $5`,
    params,
  );

  return {
    screened: Number(totals[0]?.screened ?? 0),
    eligible: Number(totals[0]?.eligible ?? 0),
    byPhc: byPhc.map((p) => ({ phcId: p.phc_id, name: p.name, screened: Number(p.screened), eligible: Number(p.eligible) })),
  };
}