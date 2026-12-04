CREATE TABLE governance.consent_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version      integer NOT NULL UNIQUE CHECK (version > 0),
  status       text NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft', 'submitted', 'approved', 'published', 'retired')),
  content      jsonb NOT NULL,
  created_by   uuid REFERENCES core.users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  submitted_by uuid REFERENCES core.users(id),
  submitted_at timestamptz,
  reviewed_by  uuid REFERENCES core.users(id),
  reviewed_at  timestamptz,
  review_note  text,
  published_by uuid REFERENCES core.users(id),
  published_at timestamptz,
  retired_at   timestamptz
);

-- At most one published version, and at most one version in progress, at any time
CREATE UNIQUE INDEX consent_versions_one_published
  ON governance.consent_versions ((true)) WHERE status = 'published';
CREATE UNIQUE INDEX consent_versions_one_in_progress
  ON governance.consent_versions ((true)) WHERE status IN ('draft', 'submitted', 'approved');

CREATE FUNCTION governance.protect_consent_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft consent versions can be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status <> 'draft' AND NEW.content IS DISTINCT FROM OLD.content THEN
    RAISE EXCEPTION 'Consent wording can only be edited while it is a draft';
  END IF;

  IF OLD.status IN ('published', 'retired') AND NEW.status NOT IN ('published', 'retired') THEN
    RAISE EXCEPTION 'A published consent version cannot go back to an earlier stage';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER consent_versions_protect
  BEFORE UPDATE OR DELETE ON governance.consent_versions
  FOR EACH ROW EXECUTE FUNCTION governance.protect_consent_version();