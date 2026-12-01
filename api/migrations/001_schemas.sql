CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS clinical;
CREATE SCHEMA IF NOT EXISTS governance;

COMMENT ON SCHEMA core       IS 'Locations, users, devices and the audit log';
COMMENT ON SCHEMA identity   IS 'ID, bio-data and contact details, encrypted, linked by random code';
COMMENT ON SCHEMA clinical   IS 'Visits, screenings, referrals and follow-ups, linked by code only';
COMMENT ON SCHEMA governance IS 'Consent, requests, decisions, access log and benefits';