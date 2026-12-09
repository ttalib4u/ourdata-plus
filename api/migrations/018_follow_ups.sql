-- Follow-up visits, scheduled by the health worker at the end of a visit.
-- Linked to the person only by their code, like every other clinical record.
CREATE TABLE clinical.follow_ups (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  local_id      uuid NOT NULL UNIQUE,
  person_code   text NOT NULL,
  phc_id        uuid NOT NULL REFERENCES core.locations(id),
  from_visit_id uuid NOT NULL REFERENCES clinical.visits(id),
  due_on        date NOT NULL,
  reason        text NOT NULL CHECK (reason IN ('urgent_referral', 'high_referral', 'moderate', 'mild', 'worker_choice')),
  note          text CHECK (note IS NULL OR length(note) <= 500),
  status        text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'done', 'missed', 'cancelled')),
  done_visit_id uuid REFERENCES clinical.visits(id),
  closed_at     timestamptz,
  closed_by     uuid REFERENCES core.users(id),
  close_note    text,
  created_by    uuid NOT NULL REFERENCES core.users(id),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT follow_ups_done_has_visit CHECK (status <> 'done' OR done_visit_id IS NOT NULL),
  CONSTRAINT follow_ups_closed_has_time CHECK (status = 'scheduled' OR closed_at IS NOT NULL)
);
CREATE INDEX follow_ups_phc_due_idx ON clinical.follow_ups (phc_id, status, due_on);
CREATE INDEX follow_ups_person_idx ON clinical.follow_ups (person_code, status);

-- At most one scheduled follow-up per person at a time.
CREATE UNIQUE INDEX follow_ups_one_open_per_person ON clinical.follow_ups (person_code) WHERE status = 'scheduled';