-- KADCHMA enrolment: people who agreed to insurance enrolment are sent to KADCHMA in batches (a CSV file),
-- and KADCHMA's answer for each person (enrolled with an enrolee ID, or rejected with a reason) is recorded.
--   pending   agreed at a visit, not sent yet
--   sent      in a batch file, waiting for KADCHMA's answer
--   enrolled  KADCHMA enrolled them
--   rejected  KADCHMA could not enrol them; a later visit with corrected details makes them pending again
ALTER TABLE identity.persons DROP CONSTRAINT persons_kadchma_status_check;
ALTER TABLE identity.persons
  ADD CONSTRAINT persons_kadchma_status_check
  CHECK (kadchma_status IN ('not_requested', 'pending', 'sent', 'enrolled', 'rejected', 'declined'));

ALTER TABLE identity.persons
  ADD COLUMN kadchma_enrolee_id text,
  ADD COLUMN kadchma_updated_at timestamptz;

CREATE TABLE governance.kadchma_batches (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference    text NOT NULL UNIQUE,
  reason       text NOT NULL CHECK (length(trim(reason)) >= 5),
  person_count integer NOT NULL CHECK (person_count > 0),
  created_by   uuid NOT NULL REFERENCES core.users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- One row per person per batch. The reference goes in the file and comes back in KADCHMA's answer,
-- so the person's internal code never leaves OurData+.
CREATE TABLE governance.kadchma_batch_people (
  reference   text PRIMARY KEY,
  batch_id    uuid NOT NULL REFERENCES governance.kadchma_batches(id),
  person_code text NOT NULL,
  result      text CHECK (result IN ('enrolled', 'rejected')),
  enrolee_id  text,
  note        text,
  result_via  text CHECK (result_via IN ('upload', 'hand')),
  result_by   uuid REFERENCES core.users(id),
  result_at   timestamptz,
  CHECK (result IS DISTINCT FROM 'enrolled' OR enrolee_id IS NOT NULL)
);
CREATE INDEX kadchma_batch_people_batch_idx ON governance.kadchma_batch_people (batch_id);
CREATE INDEX kadchma_batch_people_person_idx ON governance.kadchma_batch_people (person_code);