-- The client types are folders on the Client Dashboard, and the office may add its own.
CREATE TABLE client_folder (
    id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(20) NOT NULL UNIQUE,
    name VARCHAR(40) NOT NULL
);
CREATE UNIQUE INDEX client_folder_name_key ON client_folder (lower(name));

INSERT INTO client_folder (code, name) VALUES ('HOSPITAL', 'Hospital'), ('DIAGNOSTIC_CENTRE', 'Diagnostic centre'),
    ('DENTAL_CLINIC', 'Dental clinic'), ('LAB', 'Lab'), ('OTHER', 'Other');

ALTER TABLE client DROP CONSTRAINT client_type_valid;
ALTER TABLE client ADD CONSTRAINT client_type_folder FOREIGN KEY (type) REFERENCES client_folder (code);
