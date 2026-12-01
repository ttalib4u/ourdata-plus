import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { pool, withTransaction } from '../db.js';
import { audit } from '../lib/audit.js';
import { generateTemporaryPassword, hashPassword } from '../lib/passwords.js';

async function collectInput() {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      name: { type: 'string' },
    },
    strict: false,
    allowPositionals: true,
  });

  let email = typeof values.email === 'string' ? values.email : '';
  let name = typeof values.name === 'string' ? values.name : '';

  if (!email || !name) {
    const rl = createInterface({ input: stdin, output: stdout });
    if (!email) email = await rl.question('Administrator email: ');
    if (!name) name = await rl.question('Administrator full name: ');
    rl.close();
  }

  return z
    .object({
      email: z.string().trim().toLowerCase().email('That email address is not valid'),
      name: z.string().trim().min(2, 'Name must be at least 2 characters'),
    })
    .parse({ email, name });
}

async function main() {
  const input = await collectInput();

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await hashPassword(temporaryPassword);

  const id = await withTransaction(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO core.users (email, full_name, password_hash) VALUES ($1, $2, $3) RETURNING id`,
      [input.email, input.name, passwordHash],
    );
    const userId = rows[0].id;
    await client.query(`INSERT INTO core.user_roles (user_id, role) VALUES ($1, 'system_admin')`, [userId]);
    await audit(
      null,
      {
        action: 'user.created',
        entityType: 'user',
        entityId: userId,
        actorUserId: null,
        details: { email: input.email, roles: ['system_admin'], via: 'create-admin script' },
      },
      client,
    );
    return userId;
  });

  console.log(`\nSystem administrator created for ${input.email} (id ${id}).`);
  console.log(`Temporary password: ${temporaryPassword}`);
  console.log('You will be asked to change it at first sign-in.');
}

main()
  .catch((err) => {
    if (err instanceof z.ZodError) {
      console.error('\nCould not create the administrator:');
      for (const issue of err.issues) console.error(`- ${issue.path.join('.')}: ${issue.message}`);
    } else if ((err as { code?: string }).code === '23505') {
      console.error('\nA user with that email already exists.');
    } else {
      console.error(err);
    }
    process.exitCode = 1;
  })
  .finally(() => pool.end());