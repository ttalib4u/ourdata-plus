-- "Analysis run for you": results the data steward produces. Released only after a second person checks them.
CREATE TABLE governance.access_outputs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grant_id    uuid NOT NULL REFERENCES governance.access_grants(id),
  file_name   text NOT NULL,
  description text NOT NULL,
  content     text NOT NULL CHECK (length(content) <= 1000000),
  uploaded_by uuid NOT NULL REFERENCES core.users(id),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  status      text NOT NULL DEFAULT 'pending_check' CHECK (status IN ('pending_check', 'released', 'rejected')),
  checked_by  uuid REFERENCES core.users(id),
  checked_at  timestamptz,
  check_note  text,
  -- Nobody checks their own output
  CHECK (checked_by IS NULL OR checked_by <> uploaded_by),
  CHECK (status = 'pending_check' OR (checked_by IS NOT NULL AND checked_at IS NOT NULL))
);
CREATE INDEX access_outputs_grant_idx ON governance.access_outputs (grant_id, uploaded_at);