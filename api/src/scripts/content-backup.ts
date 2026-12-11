/*
 * Keeps the consent wording and questionnaires (with their Hausa and Pidgin translations) across a database reset.
 * reset-db saves them to content-backup.json before deleting anything; seed-demo puts them back.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type pg from 'pg';
import { consentContentSchema, type ConsentContent } from '../lib/consent/content.js';
import { definitionSchema, type ToolDefinition } from '../lib/screening/definition.js';

export const BACKUP_FILE = 'content-backup.json';

export interface ContentBackup {
  savedAt: string;
  database: string;
  consent: { published: ConsentContent | null; draft: ConsentContent | null };
  tools: { code: string; name: string; description: string | null; published: ToolDefinition | null; draft: ToolDefinition | null }[];
}

/** Reads the published version and the version in progress (if any) of the consent wording and every questionnaire. */
export async function exportContent(db: pg.Pool, database: string): Promise<ContentBackup> {
  const consent = await db.query<{ status: string; content: ConsentContent }>(
    `SELECT status, content FROM governance.consent_versions WHERE status IN ('published', 'draft', 'submitted', 'approved')`,
  );
  const tools = await db.query<{ code: string; name: string; description: string | null; status: string; definition: ToolDefinition }>(
    `SELECT t.code, t.name, t.description, v.status, v.definition
       FROM core.screening_tools t JOIN core.tool_versions v ON v.tool_id = t.id
      WHERE v.status IN ('published', 'draft', 'submitted', 'approved')
      ORDER BY t.code`,
  );
  const byCode = new Map<string, ContentBackup['tools'][number]>();
  for (const r of tools.rows) {
    const t = byCode.get(r.code) ?? { code: r.code, name: r.name, description: r.description, published: null, draft: null };
    if (r.status === 'published') t.published = r.definition;
    else t.draft = r.definition;
    byCode.set(r.code, t);
  }
  return {
    savedAt: new Date().toISOString(),
    database,
    consent: {
      published: consent.rows.find((r) => r.status === 'published')?.content ?? null,
      draft: consent.rows.find((r) => r.status !== 'published')?.content ?? null,
    },
    tools: [...byCode.values()],
  };
}

export function writeBackup(backup: ContentBackup) {
  writeFileSync(BACKUP_FILE, JSON.stringify(backup, null, 2));
}

/** The saved content, checked again so a hand-edited file cannot put broken wording on the phones. */
export function readBackup(): ContentBackup | null {
  if (!existsSync(BACKUP_FILE)) return null;
  const raw = JSON.parse(readFileSync(BACKUP_FILE, 'utf8')) as ContentBackup;
  const consent = (c: ConsentContent | null) => (c ? consentContentSchema.parse(c) : null);
  const tool = (d: ToolDefinition | null) => (d ? definitionSchema.parse(d) : null);
  return {
    ...raw,
    consent: { published: consent(raw.consent.published), draft: consent(raw.consent.draft) },
    tools: raw.tools.map((t) => ({ ...t, published: tool(t.published), draft: tool(t.draft) })),
  };
}

export function describeBackup(b: ContentBackup): string {
  const consent = [b.consent.published && 'published', b.consent.draft && 'draft'].filter(Boolean).join(' + ') || 'none';
  const tools = b.tools.map((t) => `${t.code} (${[t.published && 'published', t.draft && 'draft'].filter(Boolean).join(' + ')})`);
  const langs = b.consent.published?.languages.join(', ') ?? '';
  return `consent wording: ${consent}${langs ? ` [${langs}]` : ''}; questionnaires: ${tools.join(', ') || 'none'}`;
}