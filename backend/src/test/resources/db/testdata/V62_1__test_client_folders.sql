-- Tests only: the folders the tests file their clients in, as an office would make them.
INSERT INTO client_folder (code, name) VALUES ('HOSPITAL', 'Hospital'), ('DIAGNOSTIC_CENTRE', 'Diagnostic centre'),
    ('DENTAL_CLINIC', 'Dental clinic'), ('LAB', 'Lab'), ('OTHER', 'Other')
ON CONFLICT DO NOTHING; -- V62 keeps a folder that already holds clients
