-- Identity store: who the person is. Sensitive fields are encrypted by the API.
CREATE TABLE identity.persons (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE,
  first_name_enc  text NOT NULL,
  middle_name_enc text,
  last_name_enc   text NOT NULL,
  phone_enc       text,
  address_enc     text,
  community       text,
  sex             text NOT NULL CHECK (sex IN ('female', 'male')),
  date_of_birth   date NOT NULL,
  dob_estimated   boolean NOT NULL DEFAULT false,
  id_type         text,
  id_number_enc   text,
  id_number_hash  text,
  kadchma_status  text NOT NULL DEFAULT 'not_requested'
                  CHECK (kadchma_status IN ('not_requested', 'pending', 'enrolled', 'declined')),
  phc_id          uuid NOT NULL REFERENCES core.locations(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX persons_id_number_unique ON identity.persons (id_number_hash) WHERE id_number_hash IS NOT NULL;
CREATE INDEX persons_phc_idx ON identity.persons (phc_id);

-- Clinical store: what happened, linked only by person code.
CREATE TABLE clinical.visits (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  local_id       uuid NOT NULL UNIQUE,
  person_code    text NOT NULL,
  phc_id         uuid NOT NULL REFERENCES core.locations(id),
  worker_id      uuid NOT NULL REFERENCES core.users(id),
  device_id      uuid NOT NULL REFERENCES core.devices(id),
  language       text NOT NULL,
  consent_method text CHECK (consent_method IN ('read_aloud', 'self_read')),
  age_years      integer NOT NULL CHECK (age_years >= 18),
  started_at     timestamptz NOT NULL,
  completed_at   timestamptz NOT NULL,
  synced_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX visits_person_idx ON clinical.visits (person_code);
CREATE INDEX visits_phc_idx ON clinical.visits (phc_id, completed_at);

CREATE TABLE clinical.screenings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id        uuid NOT NULL REFERENCES clinical.visits(id),
  tool_version_id uuid NOT NULL REFERENCES core.tool_versions(id),
  tool_code       text NOT NULL,
  answers         jsonb NOT NULL,
  score           integer NOT NULL,
  max_score       integer NOT NULL,
  band_id         text,
  risks           jsonb NOT NULL DEFAULT '[]'::jsonb,
  complete        boolean NOT NULL,
  completed_at    timestamptz NOT NULL
);
CREATE INDEX screenings_visit_idx ON clinical.screenings (visit_id);

CREATE TABLE clinical.referrals (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id     uuid NOT NULL UNIQUE REFERENCES clinical.visits(id),
  person_code  text NOT NULL,
  phc_id       uuid NOT NULL REFERENCES core.locations(id),
  level        text NOT NULL CHECK (level IN ('urgent', 'high')),
  reasons      jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'closed')),
  raised_at    timestamptz NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  closed_at    timestamptz,
  closed_by    uuid REFERENCES core.users(id),
  outcome_note text
);
CREATE INDEX referrals_status_idx ON clinical.referrals (status, level, raised_at);

-- Governance store: every consent answer, never overwritten.
CREATE TABLE governance.consents (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  person_code        text NOT NULL,
  visit_id           uuid REFERENCES clinical.visits(id),
  purpose            text NOT NULL CHECK (purpose IN ('care', 'kadchma', 'planning', 'research', 'ai')),
  answer             text NOT NULL CHECK (answer IN ('yes', 'no')),
  consent_version_id uuid NOT NULL REFERENCES governance.consent_versions(id),
  language           text NOT NULL,
  method             text,
  source             text NOT NULL DEFAULT 'visit',
  answered_at        timestamptz NOT NULL,
  recorded_by        uuid REFERENCES core.users(id),
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consents_person_idx ON governance.consents (person_code, purpose, answered_at DESC);

CREATE TRIGGER consents_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.consents
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();

-- Each person's latest answer for each purpose
CREATE VIEW governance.current_consents AS
  SELECT DISTINCT ON (person_code, purpose)
         person_code, purpose, answer, answered_at, consent_version_id
    FROM governance.consents
   ORDER BY person_code, purpose, answered_at DESC, id DESC;

CREATE TABLE governance.receipt_codes (
  code        text PRIMARY KEY,
  person_code text NOT NULL,
  visit_id    uuid REFERENCES clinical.visits(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Outgoing SMS, sent once a provider is connected
CREATE TABLE core.sms_outbox (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_enc    text NOT NULL,
  body_enc     text NOT NULL,
  purpose      text NOT NULL,
  status       text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'failed')),
  attempts     integer NOT NULL DEFAULT 0,
  last_error   text,
  provider_ref text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  sent_at      timestamptz
);
CREATE INDEX sms_outbox_status_idx ON core.sms_outbox (status, created_at);