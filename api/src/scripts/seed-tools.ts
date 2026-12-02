import { pool, withTransaction } from '../db.js';
import { audit } from '../lib/audit.js';
import { definitionSchema } from '../lib/screening/definition.js';
import { SEED_TOOLS } from '../lib/screening/seeds.js';
import { checkDefinition } from '../lib/screening/validate.js';

async function main() {
  for (const seed of SEED_TOOLS) {
    const definition = definitionSchema.parse(seed.definition);
    const issues = checkDefinition(definition);
    if (issues.length > 0) {
      throw new Error(`${seed.code} has problems: ${issues.map((i) => i.message).join('; ')}`);
    }

    const existing = await pool.query('SELECT id FROM core.screening_tools WHERE code = $1', [seed.code]);
    if (existing.rows.length > 0) {
      console.log(`${seed.code} already exists, skipped`);
      continue;
    }

    await withTransaction(async (client) => {
      const tool = await client.query<{ id: string }>(
        'INSERT INTO core.screening_tools (code, name, description) VALUES ($1, $2, $3) RETURNING id',
        [seed.code, seed.name, seed.description],
      );
      const toolId = tool.rows[0].id;
      const version = await client.query<{ id: string }>(
        `INSERT INTO core.tool_versions (tool_id, version, status, definition)
         VALUES ($1, 1, 'draft', $2) RETURNING id`,
        [toolId, definition],
      );
      await audit(
        null,
        {
          action: 'tool.created',
          entityType: 'screening_tool',
          entityId: toolId,
          actorUserId: null,
          details: { code: seed.code, versionId: version.rows[0].id, via: 'seed-tools script' },
        },
        client,
      );
    });
    console.log(`${seed.code} added as a draft (version 1)`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());