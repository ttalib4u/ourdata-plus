ALTER TABLE clinical.referrals
  ADD COLUMN outcome text CHECK (outcome IN ('seen_at_phc', 'referred_on', 'declined', 'not_reached', 'other')),
  ADD COLUMN first_action_at timestamptz;

ALTER TABLE clinical.referrals
  ADD CONSTRAINT referrals_closed_has_outcome CHECK (status <> 'closed' OR outcome IS NOT NULL);

-- Follow-up notes: permanent, never edited or deleted
CREATE TABLE clinical.referral_notes (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  referral_id uuid NOT NULL REFERENCES clinical.referrals(id),
  author_id   uuid NOT NULL REFERENCES core.users(id),
  note        text NOT NULL CHECK (length(trim(note)) BETWEEN 2 AND 2000),
  status_from text NOT NULL,
  status_to   text NOT NULL,
  outcome     text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX referral_notes_referral_idx ON clinical.referral_notes (referral_id, created_at);

CREATE TRIGGER referral_notes_no_update_delete
  BEFORE UPDATE OR DELETE ON clinical.referral_notes
  FOR EACH ROW EXECUTE FUNCTION core.prevent_change();