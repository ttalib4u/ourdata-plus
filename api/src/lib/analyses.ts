/* The menu of approved statistics. Kept free of imports so the request schema can use it. */

export const ANALYSES = [
  'average_score',
  'severity_rates',
  'group_difference',
  'monthly_trend',
  'correlation',
  'regression',
] as const;
export type Analysis = (typeof ANALYSES)[number];

/** Which kinds of data each analysis needs. Checked when the request is submitted. */
export const ANALYSIS_NEEDS: Record<Analysis, { fields: string[]; anyOf?: string[]; minTools?: number }> = {
  average_score: { fields: ['scores'] },
  severity_rates: { fields: ['severity'] },
  group_difference: { fields: ['scores'], anyOf: ['sex', 'phc'] },
  monthly_trend: { fields: ['scores', 'visit_month'] },
  correlation: { fields: ['scores'], minTools: 2 },
  regression: { fields: ['scores', 'age_band', 'sex'] },
};