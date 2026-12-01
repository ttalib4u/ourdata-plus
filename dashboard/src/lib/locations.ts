export const LEVELS = ['state', 'lga', 'ward', 'community', 'phc'] as const;

export type LocationLevel = (typeof LEVELS)[number];

interface LevelLabels {
  title: string;
  plural: string;
  noun: string;
  nouns: string;
}

export const LEVEL_LABELS: Record<LocationLevel, LevelLabels> = {
  state: { title: 'State', plural: 'States', noun: 'state', nouns: 'states' },
  lga: { title: 'LGA', plural: 'LGAs', noun: 'LGA', nouns: 'LGAs' },
  ward: { title: 'Ward', plural: 'Wards', noun: 'ward', nouns: 'wards' },
  community: { title: 'Community', plural: 'Communities', noun: 'community', nouns: 'communities' },
  phc: { title: 'PHC', plural: 'PHCs', noun: 'PHC', nouns: 'PHCs' },
};

export function childLevelOf(level: LocationLevel): LocationLevel | null {
  const index = LEVELS.indexOf(level);
  return index < LEVELS.length - 1 ? LEVELS[index + 1] : null;
}

export interface Location {
  id: string;
  level: LocationLevel;
  parentId: string | null;
  name: string;
  code: string | null;
  phone: string | null;
  address: string | null;
  isActive: boolean;
  childCount: number;
  createdAt: string;
  updatedAt: string;
}