import { describe, expect, it } from 'vitest';
import { childLevelOf } from '../src/lib/locations.js';

describe('location levels', () => {
  it('follows state, LGA, ward, community, PHC', () => {
    expect(childLevelOf('state')).toBe('lga');
    expect(childLevelOf('lga')).toBe('ward');
    expect(childLevelOf('ward')).toBe('community');
    expect(childLevelOf('community')).toBe('phc');
    expect(childLevelOf('phc')).toBeNull();
  });
});