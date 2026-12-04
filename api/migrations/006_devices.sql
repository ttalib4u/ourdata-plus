CREATE TABLE core.devices (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES core.users(id),
  label               text NOT NULL CHECK (length(trim(label)) BETWEEN 2 AND 80),
  user_agent          text,
  recovery_secret_enc text NOT NULL,
  registered_at       timestamptz NOT NULL DEFAULT now(),
  last_seen_at        timestamptz,
  revoked_at          timestamptz,
  revoked_by          uuid REFERENCES core.users(id),
  revoke_reason       text
);

CREATE INDEX devices_user_idx ON core.devices (user_id);

COMMENT ON COLUMN core.devices.recovery_secret_enc IS
  'Encrypted with DATA_ENCRYPTION_KEY. Lets a health worker reset a forgotten PIN without losing unsynced records.';