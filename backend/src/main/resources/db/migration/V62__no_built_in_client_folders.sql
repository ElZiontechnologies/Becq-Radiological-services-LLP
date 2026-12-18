-- The office makes its own client folders: none is built in.
-- V35 added Hospital, Diagnostic centre, Dental clinic, Lab and Other. Each one that holds no client goes;
-- one that holds clients stays, as if the office had made it.
DELETE FROM client_folder f
WHERE f.code IN ('HOSPITAL', 'DIAGNOSTIC_CENTRE', 'DENTAL_CLINIC', 'LAB', 'OTHER')
  AND NOT EXISTS (SELECT 1 FROM client c WHERE c.type = f.code);
