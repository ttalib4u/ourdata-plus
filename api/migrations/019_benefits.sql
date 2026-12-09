-- The benefit ledger: money that comes back to the community, and how the community council decides to spend it.
-- One shared fund. Every entry is permanent; a mistake is fixed with a correction entry, never an edit.

CREATE TABLE governance.benefit_income (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind         text NOT NULL CHECK (kind IN ('access_fee', 'grant', 'donation', 'correction')),
  amount_naira integer NOT NULL CHECK (amount_naira <> 0),
  received_on  date NOT NULL,
  source       text NOT NULL CHECK (length(btrim(source)) >= 2),
  -- A private donor may not want their name on the public ledger
  source_public boolean NOT NULL DEFAULT true,
  reference    text,
  note         text,
  grant_id     uuid UNIQUE REFERENCES governance.access_grants(id),
  recorded_by  uuid REFERENCES core.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- Only a correction can take money away, and it must say why
  CHECK (kind = 'correction' OR amount_naira > 0),
  CHECK (kind <> 'correction' OR length(btrim(coalesce(note, ''))) >= 10),
  CHECK ((kind = 'access_fee') = (grant_id IS NOT NULL))
);
CREATE INDEX benefit_income_received_idx ON governance.benefit_income (received_on DESC);

CREATE TRIGGER benefit_income_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.benefit_income
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();

-- Fees already paid before the ledger existed
INSERT INTO governance.benefit_income (kind, amount_naira, received_on, source, reference, grant_id, recorded_by, created_at)
SELECT 'access_fee', g.fee_naira, (g.payment->>'paidOn')::date, r.org_name, r.reference, g.id,
       (g.payment->>'recordedBy')::uuid, g.updated_at
  FROM governance.access_grants g
  JOIN governance.data_requests r ON r.id = g.request_id
 WHERE g.payment IS NOT NULL AND g.fee_naira > 0;

-- Spending proposals, voted on by the council
CREATE TABLE governance.benefit_proposals (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference         text NOT NULL UNIQUE,
  title             text NOT NULL CHECK (length(btrim(title)) BETWEEN 5 AND 120),
  purpose           text NOT NULL CHECK (length(btrim(purpose)) BETWEEN 20 AND 2000),
  amount_naira      integer NOT NULL CHECK (amount_naira > 0),
  phc_id            uuid REFERENCES core.locations(id),
  beneficiary       text,
  status            text NOT NULL DEFAULT 'with_council'
                    CHECK (status IN ('with_council', 'approved', 'declined', 'withdrawn', 'paid')),
  proposed_by       uuid NOT NULL REFERENCES core.users(id),
  tally             jsonb,
  public_summary    text,
  decided_by        uuid REFERENCES core.users(id),
  decided_at        timestamptz,
  paid_amount_naira integer CHECK (paid_amount_naira > 0),
  paid_on           date,
  paid_reference    text,
  paid_note         text,
  paid_by           uuid REFERENCES core.users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('approved', 'declined') OR (decided_at IS NOT NULL AND tally IS NOT NULL)),
  CHECK (status <> 'paid' OR (paid_amount_naira IS NOT NULL AND paid_amount_naira <= amount_naira
                              AND paid_on IS NOT NULL AND length(btrim(coalesce(paid_reference, ''))) >= 3))
);
CREATE INDEX benefit_proposals_status_idx ON governance.benefit_proposals (status, created_at DESC);

-- Council votes on spending. Append-only; the latest vote per member counts.
CREATE TABLE governance.benefit_votes (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  proposal_id  uuid NOT NULL REFERENCES governance.benefit_proposals(id),
  member_id    uuid NOT NULL REFERENCES core.users(id),
  vote         text NOT NULL CHECK (vote IN ('approve', 'decline', 'recuse')),
  comment      text,
  entered_by   uuid NOT NULL REFERENCES core.users(id),
  meeting_note text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (vote <> 'recuse' OR length(btrim(coalesce(comment, ''))) >= 5),
  CHECK (entered_by = member_id OR length(btrim(coalesce(meeting_note, ''))) >= 5)
);
CREATE INDEX benefit_votes_proposal_idx ON governance.benefit_votes (proposal_id, member_id, created_at DESC);

CREATE TRIGGER benefit_votes_no_update_delete
  BEFORE UPDATE OR DELETE ON governance.benefit_votes
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();