import { pool } from '../db.js';
import { decryptText } from './encryption.js';

export interface Contact {
  fullName: string;
  phone: string | null;
  address: string | null;
  community: string | null;
  dateOfBirth: string;
  dobEstimated: boolean;
  sex: 'female' | 'male';
}

const orNull = (value: string | null) => (value ? decryptText(value) : null);

/** A person's contact details, decrypted. Callers must check permission and log the reason first. */
export async function loadContact(personCode: string): Promise<Contact | null> {
  const { rows } = await pool.query<{
    first_name_enc: string;
    middle_name_enc: string | null;
    last_name_enc: string;
    phone_enc: string | null;
    address_enc: string | null;
    community: string | null;
    date_of_birth: string;
    dob_estimated: boolean;
    sex: 'female' | 'male';
  }>(
    `SELECT first_name_enc, middle_name_enc, last_name_enc, phone_enc, address_enc, community,
            to_char(date_of_birth, 'YYYY-MM-DD') AS date_of_birth, dob_estimated, sex
       FROM identity.persons WHERE code = $1`,
    [personCode],
  );
  const p = rows[0];
  if (!p) return null;
  return {
    fullName: [decryptText(p.first_name_enc), orNull(p.middle_name_enc), decryptText(p.last_name_enc)].filter(Boolean).join(' '),
    phone: orNull(p.phone_enc),
    address: orNull(p.address_enc),
    community: p.community,
    dateOfBirth: p.date_of_birth,
    dobEstimated: p.dob_estimated,
    sex: p.sex,
  };
}