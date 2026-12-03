ALTER TABLE core.users
  ADD COLUMN phc_id uuid REFERENCES core.locations(id) ON DELETE RESTRICT;

CREATE INDEX users_phc_idx ON core.users (phc_id);

COMMENT ON COLUMN core.users.phc_id IS 'The one PHC a health worker (or facility head) is assigned to';

CREATE FUNCTION core.check_user_phc() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.phc_id IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM core.locations WHERE id = NEW.phc_id AND level = 'phc') THEN
    RAISE EXCEPTION 'A user can only be assigned to a PHC';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_check_phc
  BEFORE INSERT OR UPDATE OF phc_id ON core.users
  FOR EACH ROW EXECUTE FUNCTION core.check_user_phc();