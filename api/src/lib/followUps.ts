/** Follow-up visits: who can manage them, why they are scheduled, and the date rules. */

export const FOLLOW_UP_REASONS = ['urgent_referral', 'high_referral', 'moderate', 'mild', 'worker_choice'] as const;
export type FollowUpReason = (typeof FOLLOW_UP_REASONS)[number];

export const FOLLOW_UP_STATUSES = ['scheduled', 'done', 'missed', 'cancelled'] as const;
export type FollowUpStatus = (typeof FOLLOW_UP_STATUSES)[number];

/** Dashboard roles that manage follow-ups. The same people who follow up referrals. */
export const FOLLOW_UP_ROLES = ['clinical_supervisor', 'facility_head'] as const;

/** The furthest ahead a follow-up can be booked. */
export const MAX_DAYS_AHEAD = 365;

/** The phone downloads follow-ups that are overdue or due within this many days. */
export const PHONE_WINDOW_DAYS = 14;

/** A missed follow-up stays on the phone this long, so the person is still found if they come back. */
export const MISSED_KEPT_DAYS = 60;

/** Today's date in Nigeria, in SQL. */
export const TODAY_SQL = `(now() AT TIME ZONE 'Africa/Lagos')::date`;

/** The calendar date in Nigeria of a moment, as YYYY-MM-DD. */
export function lagosDate(moment: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(moment);
}

/** Whole days from one YYYY-MM-DD date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Why a due date is not allowed, or null. It must be after the given day and within a year of it. */
export function dueDateProblem(dueOn: string, after: string): string | null {
  const parsed = new Date(`${dueOn}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dueOn) {
    return 'Give a valid date';
  }
  const days = daysBetween(after, dueOn);
  if (days < 1) return 'The follow-up date must be after the visit';
  if (days > MAX_DAYS_AHEAD) return 'The follow-up date must be within a year';
  return null;
}