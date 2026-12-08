-- What an approved request may receive, for how long. Created when the council approves.
CREATE TABLE governance.access_grants (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id      uuid NOT NULL UNIQUE REFERENCES governance.data_requests(id),
  status          text NOT NULL DEFAULT 'awaiting_agreement'
                  CHECK (status IN ('awaiting_agreement', 'active', 'revoked', 'closed')),
  access_type     text NOT NULL CHECK (access_type IN ('aggregate', 'secure_environment', 'extract')),
  purpose         text NOT NULL CHECK (purpose IN ('planning', 'research', 'ai')),
  scope           jsonb NOT NULL,
  conditions      text,
  duration_months integer NOT NULL CHECK (duration_months BETWEEN 1 AND 36),
  agreement       jsonb,
  starts_at       timestamptz,
  ends_at         timestamptz,
  ended_reason    text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'active' OR (agreement IS NOT NULL AND starts_at IS NOT NULL AND ends_at IS NOT NULL))
);

-- Every use of a grant, by staff or by the requester. Never changed or deleted.
CREATE TABLE governance.access_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  grant_id    uuid NOT NULL REFERENCES governance.access_grants(id),
  action      text NOT NULL,
  actor_id    uuid REFERENCES core.users(id),
  actor_label text NOT NULL,
  ip_address  text,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_log_grant_idx ON governance.access_log (grant_id, created_at);

CREATE TRIGGER access_log_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.access_log
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();

-- Requests the council approved before this step get their grant now.
INSERT INTO governance.access_grants (request_id, access_type, purpose, scope, conditions, duration_months)
SELECT r.id, r.access_type, r.purpose, r.data_elements, d.conditions, r.duration_months
  FROM governance.council_decisions d
  JOIN governance.data_requests r ON r.id = d.request_id
 WHERE d.outcome = 'approved';