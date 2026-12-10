-- People change their sharing choices without SMS or USSD, which are hard to set up in many places:
--   self_service  on the public site, with the code on their card and their date of birth
--   health_worker in person, through a health worker's app
--   phone_line    by calling or texting their PHC's line; a health worker enters the change
-- Each change is a new consent row, like every other consent answer. ('change' is from early demo data.)
ALTER TABLE governance.consents
  ADD CONSTRAINT consents_source_check CHECK (source IN ('visit', 'self_service', 'health_worker', 'phone_line', 'change'));

-- Failed code and date-of-birth checks, so a date of birth cannot be guessed for a known card code
CREATE TABLE governance.choice_attempts (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code       text NOT NULL,
  ok         boolean NOT NULL,
  channel    text NOT NULL CHECK (channel IN ('self_service', 'health_worker')),
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX choice_attempts_code_idx ON governance.choice_attempts (code, created_at DESC);

-- SMS is no longer used: receipts are given on the printed card
DROP TABLE core.sms_outbox;