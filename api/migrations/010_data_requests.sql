CREATE TABLE governance.data_requests (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference         text NOT NULL UNIQUE,
  tracking_key_hash text NOT NULL,
  status            text NOT NULL DEFAULT 'submitted' CHECK (status IN (
                      'submitted', 'needs_info', 'under_review', 'with_council',
                      'approved', 'declined', 'withdrawn', 'closed')),
  org_name          text NOT NULL,
  org_type          text NOT NULL CHECK (org_type IN ('university', 'government', 'ngo', 'health_facility', 'company', 'other')),
  contact_name      text NOT NULL,
  contact_email     text NOT NULL,
  contact_phone     text,
  country           text NOT NULL,
  title             text NOT NULL,
  purpose           text NOT NULL CHECK (purpose IN ('planning', 'research', 'ai')),
  summary           text NOT NULL,
  description       text NOT NULL,
  commercial        boolean NOT NULL,
  access_type       text NOT NULL CHECK (access_type IN ('aggregate', 'secure_environment', 'extract')),
  data_elements     jsonb NOT NULL,
  duration_months   integer NOT NULL CHECK (duration_months BETWEEN 1 AND 36),
  benefits          text NOT NULL,
  fee_naira         numeric(14, 2),
  ethics            jsonb NOT NULL,
  cross_border      jsonb NOT NULL,
  declarations      jsonb NOT NULL,
  submitted_at      timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX data_requests_status_idx ON governance.data_requests (status, submitted_at);

-- Everything that happens to a request. Rows with a public message are shown to the requester.
CREATE TABLE governance.request_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id     uuid NOT NULL REFERENCES governance.data_requests(id),
  event          text NOT NULL,
  status_to      text,
  public_message text,
  internal_note  text,
  actor_id       uuid REFERENCES core.users(id),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX request_events_request_idx ON governance.request_events (request_id, created_at);

CREATE TRIGGER request_events_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.request_events
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();