CREATE TABLE core.locations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level      text NOT NULL CHECK (level IN ('state', 'lga', 'ward', 'community', 'phc')),
  parent_id  uuid REFERENCES core.locations(id) ON DELETE RESTRICT,
  name       text NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 120),
  code       text,
  phone      text,
  address    text,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX locations_name_unique
  ON core.locations (level, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
CREATE UNIQUE INDEX locations_code_unique ON core.locations (code) WHERE code IS NOT NULL;
CREATE INDEX locations_parent_idx ON core.locations (parent_id);

COMMENT ON COLUMN core.locations.code IS 'Optional external code, for example a DHIS2 organisation unit ID';

CREATE FUNCTION core.check_location_parent() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  expected_parent text;
  actual_parent   text;
BEGIN
  expected_parent := CASE NEW.level
    WHEN 'state'     THEN NULL
    WHEN 'lga'       THEN 'state'
    WHEN 'ward'      THEN 'lga'
    WHEN 'community' THEN 'ward'
    WHEN 'phc'       THEN 'community'
  END;

  IF expected_parent IS NULL THEN
    IF NEW.parent_id IS NOT NULL THEN
      RAISE EXCEPTION 'A state cannot sit inside another location';
    END IF;
    RETURN NEW;
  END IF;

  SELECT level INTO actual_parent FROM core.locations WHERE id = NEW.parent_id;
  IF actual_parent IS DISTINCT FROM expected_parent THEN
    RAISE EXCEPTION 'A % must sit inside a %', NEW.level, expected_parent;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER locations_check_parent
  BEFORE INSERT OR UPDATE OF level, parent_id ON core.locations
  FOR EACH ROW EXECUTE FUNCTION core.check_location_parent();