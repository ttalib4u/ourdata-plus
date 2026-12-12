-- Test mode only. Tracking keys are stored as hashes and cannot be read back, so the demo seed also keeps the
-- plain keys of the made-up requests it creates here, for the "pick a demo request" list on the Track page.
-- Nothing else writes to this table, and the API only reads it when DEMO_MODE is on.
CREATE TABLE governance.demo_tracking_keys (
  reference    text PRIMARY KEY REFERENCES governance.data_requests(reference) ON DELETE CASCADE,
  tracking_key text NOT NULL,
  label        text NOT NULL
);