-- Safety committee: each member's own decision on a request. The latest one per member counts.
CREATE TABLE governance.committee_decisions (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES governance.data_requests(id),
  member_id  uuid NOT NULL REFERENCES core.users(id),
  decision   text NOT NULL CHECK (decision IN ('clear', 'stop', 'recuse')),
  ground     text CHECK (ground IN ('legal', 'ethics', 'data_protection', 'clinical_safety')),
  reason     text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (decision <> 'stop' OR (ground IS NOT NULL AND length(btrim(coalesce(reason, ''))) >= 20)),
  CHECK (decision <> 'recuse' OR length(btrim(coalesce(reason, ''))) >= 5)
);
CREATE INDEX committee_decisions_request_idx ON governance.committee_decisions (request_id, member_id, created_at DESC);

CREATE TRIGGER committee_decisions_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.committee_decisions
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();

-- Which seat each council member holds. Youth, lived experience and community seats are the community majority.
CREATE TABLE governance.council_seats (
  user_id    uuid PRIMARY KEY REFERENCES core.users(id) ON DELETE CASCADE,
  seat       text NOT NULL CHECK (seat IN ('youth', 'lived_experience', 'community', 'facility_head', 'host')),
  updated_by uuid REFERENCES core.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Council votes. Append-only: a member can change their vote until voting closes; the latest one counts.
CREATE TABLE governance.council_votes (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id   uuid NOT NULL REFERENCES governance.data_requests(id),
  member_id    uuid NOT NULL REFERENCES core.users(id),
  vote         text NOT NULL CHECK (vote IN ('approve', 'approve_conditions', 'decline', 'recuse')),
  comment      text,
  conditions   text,
  entered_by   uuid NOT NULL REFERENCES core.users(id),
  meeting_note text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (vote <> 'approve_conditions' OR length(btrim(coalesce(conditions, ''))) >= 5),
  -- A vote entered for someone else must say when and where they gave it
  CHECK (entered_by = member_id OR length(btrim(coalesce(meeting_note, ''))) >= 5)
);
CREATE INDEX council_votes_request_idx ON governance.council_votes (request_id, member_id, created_at DESC);

CREATE TRIGGER council_votes_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.council_votes
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();

-- The council's final decision, worked out from the votes when voting closes.
CREATE TABLE governance.council_decisions (
  request_id     uuid PRIMARY KEY REFERENCES governance.data_requests(id),
  outcome        text NOT NULL CHECK (outcome IN ('approved', 'declined')),
  tally          jsonb NOT NULL,
  conditions     text,
  public_summary text NOT NULL,
  decided_by     uuid NOT NULL REFERENCES core.users(id),
  decided_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER council_decisions_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.council_decisions
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();