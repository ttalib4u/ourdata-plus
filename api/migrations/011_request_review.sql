-- The safety committee's checks. Append-only: a new row replaces the last result for that check.
CREATE TABLE governance.request_checks (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id  uuid NOT NULL REFERENCES governance.data_requests(id),
  check_key   text NOT NULL CHECK (check_key IN (
                'lawful_basis', 'ethics', 'cross_border', 'minimisation', 'consent_match', 'clinical_safety')),
  result      text NOT NULL CHECK (result IN ('pass', 'concern', 'fail')),
  note        text,
  reviewer_id uuid NOT NULL REFERENCES core.users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (result = 'pass' OR length(btrim(coalesce(note, ''))) >= 5)
);
CREATE INDEX request_checks_request_idx ON governance.request_checks (request_id, check_key, created_at DESC);

CREATE TRIGGER request_checks_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.request_checks
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();