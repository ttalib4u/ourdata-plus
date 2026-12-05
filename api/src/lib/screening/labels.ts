import { pool } from '../../db.js';
import type { LocalText } from './definition.js';

export interface ToolLabels {
  name: string;
  bands: Map<string, LocalText>;
}

/** Tool names and severity band labels for the exact tool versions used. */
export async function loadToolLabels(versionIds: string[]): Promise<Map<string, ToolLabels>> {
  const unique = [...new Set(versionIds)];
  if (unique.length === 0) return new Map();
  const { rows } = await pool.query<{ id: string; name: string; bands: Array<{ id: string; label: LocalText }> | null }>(
    `SELECT tv.id, t.name, tv.definition->'severityBands' AS bands
       FROM core.tool_versions tv
       JOIN core.screening_tools t ON t.id = tv.tool_id
      WHERE tv.id = ANY($1::uuid[])`,
    [unique],
  );
  return new Map(
    rows.map((r) => [r.id, { name: r.name, bands: new Map((r.bands ?? []).map((b) => [b.id, b.label])) }]),
  );
}