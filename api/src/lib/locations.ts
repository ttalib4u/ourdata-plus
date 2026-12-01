export const LEVELS = ['state', 'lga', 'ward', 'community', 'phc'] as const;

export type LocationLevel = (typeof LEVELS)[number];

export const LEVEL_NOUNS: Record<LocationLevel, string> = {
  state: 'state',
  lga: 'LGA',
  ward: 'ward',
  community: 'community',
  phc: 'PHC',
};

export function childLevelOf(level: LocationLevel): LocationLevel | null {
  const index = LEVELS.indexOf(level);
  return index < LEVELS.length - 1 ? LEVELS[index + 1] : null;
}