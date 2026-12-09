-- The council sets a fee for each approved request (0 means waived). Access opens only once the agreement
-- is signed and, when there is a fee, the full payment is confirmed.
ALTER TABLE governance.council_decisions
  ADD COLUMN fee_naira integer CHECK (fee_naira >= 0);

ALTER TABLE governance.access_grants
  ADD COLUMN fee_naira integer NOT NULL DEFAULT 0 CHECK (fee_naira >= 0),
  ADD COLUMN payment   jsonb;

ALTER TABLE governance.access_grants DROP CONSTRAINT access_grants_status_check;
ALTER TABLE governance.access_grants ADD CONSTRAINT access_grants_status_check
  CHECK (status IN ('awaiting_agreement', 'awaiting_payment', 'active', 'revoked', 'closed'));

-- The database itself refuses to open access that has a fee but no confirmed payment.
ALTER TABLE governance.access_grants ADD CONSTRAINT access_grants_paid_check
  CHECK (status <> 'active' OR fee_naira = 0 OR payment IS NOT NULL);