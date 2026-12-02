CREATE TABLE core.screening_tools (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{2,20}$'),
  name        text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  description text,
  created_by  uuid REFERENCES core.users(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE core.tool_versions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_id      uuid NOT NULL REFERENCES core.screening_tools(id) ON DELETE CASCADE,
  version      integer NOT NULL CHECK (version > 0),
  status       text NOT NULL DEFAULT 'draft'
               CHECK (status IN ('draft', 'submitted', 'approved', 'published', 'retired')),
  definition   jsonb NOT NULL,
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
  retired_at   timestamptz,
  UNIQUE (tool_id, version)
);

CREATE UNIQUE INDEX tool_versions_one_published
  ON core.tool_versions (tool_id) WHERE status = 'published';
CREATE UNIQUE INDEX tool_versions_one_in_progress
  ON core.tool_versions (tool_id) WHERE status IN ('draft', 'submitted', 'approved');

CREATE FUNCTION core.protect_tool_version() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN
      RAISE EXCEPTION 'Only draft tool versions can be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status <> 'draft' AND NEW.definition IS DISTINCT FROM OLD.definition THEN
    RAISE EXCEPTION 'A tool version can only be edited while it is a draft';
  END IF;

  IF OLD.status IN ('published', 'retired') AND NEW.status NOT IN ('published', 'retired') THEN
    RAISE EXCEPTION 'A published version cannot go back to an earlier stage';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER tool_versions_protect
  BEFORE UPDATE OR DELETE ON core.tool_versions
  FOR EACH ROW EXECUTE FUNCTION core.protect_tool_version();