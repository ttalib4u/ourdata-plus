-- "Analysis run for you" is replaced by "Approved statistics": analyses the system runs itself.
ALTER TABLE governance.data_requests DROP CONSTRAINT data_requests_access_type_check;
ALTER TABLE governance.access_grants DROP CONSTRAINT access_grants_access_type_check;

-- Test requests that used the old option become statistics requests with one analysis.
UPDATE governance.data_requests
   SET access_type = 'statistics',
       data_elements = jsonb_set(data_elements, '{analyses}', '["average_score"]'::jsonb)
 WHERE access_type = 'secure_environment';
UPDATE governance.access_grants
   SET access_type = 'statistics',
       scope = jsonb_set(scope, '{analyses}', '["average_score"]'::jsonb)
 WHERE access_type = 'secure_environment';

ALTER TABLE governance.data_requests
  ADD CONSTRAINT data_requests_access_type_check CHECK (access_type IN ('aggregate', 'statistics', 'extract'));
ALTER TABLE governance.access_grants
  ADD CONSTRAINT access_grants_access_type_check CHECK (access_type IN ('aggregate', 'statistics', 'extract'));

-- Uploaded outputs are no longer used.
DROP TABLE governance.access_outputs;