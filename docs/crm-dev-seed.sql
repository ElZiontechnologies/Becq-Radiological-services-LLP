-- Sample data for development only. NOT a Flyway migration: never load it in production.
-- Load into a migrated, empty CRM: psql "$DB" -v ON_ERROR_STOP=1 -1 -f docs/crm-dev-seed.sql
-- Dates are relative to CURRENT_DATE, so there are always overdue, due-soon, valid and never-tested machines.

INSERT INTO client (client_code, name, name_norm, type, phone, email, address, city, district, state, state_code, pin,
                    gstin, elora_institute_id, rso_name, rso_approval_no, nabh_status, nabh_no, nabh_valid_until, nabh_next_assessment)
VALUES
    ('CL-0001', 'KG Hospital', 'kg hospital', 'HOSPITAL', '0422 2200001', 'office@kg.example', 'Arts College Road', 'Coimbatore', 'Coimbatore', 'Tamil Nadu', '33', '641018',
     '33AABCK1234F1Z6', 'TN-10231', 'Sample RSO One', 'RSO/TN/0101', 'ACCREDITED', 'H-2021-0456', CURRENT_DATE + 300, CURRENT_DATE + 75),
    ('CL-0002', 'Sri Murugan Scans', 'sri murugan scans', 'DIAGNOSTIC_CENTRE', '0422 2200002', NULL, 'Avinashi Road, Peelamedu', 'Coimbatore', 'Coimbatore', 'Tamil Nadu', '33', '641004',
     NULL, 'TN-10452', NULL, NULL, 'NOT_ACCREDITED', NULL, NULL, NULL),
    ('CL-0003', 'Smile Dental Clinic', 'smile dental clinic', 'DENTAL_CLINIC', '0421 2200003', NULL, 'Kumaran Road', 'Tiruppur', 'Tiruppur', 'Tamil Nadu', '33', '641601',
     NULL, NULL, NULL, NULL, 'NOT_ACCREDITED', NULL, NULL, NULL),
    ('CL-0004', 'Palakkad Medical Centre', 'palakkad medical centre', 'HOSPITAL', '0491 2200004', 'admin@pmc.example', 'Stadium Bypass Road', 'Palakkad', 'Palakkad', 'Kerala', '32', '678001',
     NULL, 'KL-20110', 'Sample RSO Two', 'RSO/KL/0202', 'APPLIED', NULL, NULL, NULL),
    ('CL-0005', 'Erode Ortho Hospital', 'erode ortho hospital', 'HOSPITAL', '0424 2200005', NULL, 'Perundurai Road', 'Erode', 'Erode', 'Tamil Nadu', '33', '638011',
     NULL, NULL, NULL, NULL, 'NOT_ACCREDITED', NULL, NULL, NULL),
    ('CL-0006', 'Nilgiri Diagnostics Lab', 'nilgiri diagnostics lab', 'LAB', NULL, NULL, 'Commercial Road', 'Udhagamandalam', 'The Nilgiris', 'Tamil Nadu', '33', '643001',
     NULL, NULL, NULL, NULL, 'NOT_ACCREDITED', NULL, NULL, NULL);

INSERT INTO client_contact (client_id, name, designation, phone, email, is_primary)
SELECT c.id, v.name, v.designation, v.phone, v.email, v.is_primary
FROM (VALUES ('CL-0001', 'Sample Contact A', 'Biomedical engineer', '9000000001', 'bme@kg.example', TRUE),
             ('CL-0001', 'Sample Contact B', 'Accounts', '9000000002', NULL, FALSE),
             ('CL-0002', 'Sample Contact C', 'Manager', '9000000003', NULL, TRUE),
             ('CL-0003', 'Sample Contact D', 'Dentist', '9000000004', NULL, TRUE),
             ('CL-0004', 'Sample Contact E', 'Administrator', '9000000005', NULL, TRUE),
             ('CL-0005', 'Sample Contact F', 'OT in-charge', '9000000006', NULL, TRUE)) AS v (code, name, designation, phone, email, is_primary)
JOIN client c ON c.client_code = v.code;

-- due_in = days from today until the next due date; NULL = never tested.
-- The last QA date is worked back from it, then the due date is computed forward with the app's own rule.
INSERT INTO equipment (client_id, modality, make, model, serial_no, serial_norm, aerb_equipment_id, aerb_status, licence_reg_no,
                       tube_serial, max_kvp, max_ma, room, last_qa_date, next_due_date)
SELECT c.id, v.modality, v.make, v.model, v.serial, upper(regexp_replace(v.serial, '[[:space:]/-]', '', 'g')), v.aerb_id,
       v.aerb_status, v.licence, v.tube, v.kvp, v.ma, v.room, q.last_qa,
       (q.last_qa + make_interval(months => 24) - INTERVAL '1 day')::date
FROM (VALUES
    ('CL-0001', 'C_ARM',                       'Siemens',   'Cios Fusion',   'CF-20391',  'G-XR-104331', 'LICENCE',         'TN/LIC/1001', 'TB-771', 110, 24,   'OT 2',       -8),
    ('CL-0001', 'FIXED_RADIOGRAPHY',           'Philips',   'DuraDiagnost',  'DD-88120',  'G-XR-104332', 'REGISTRATION',    'TN/REG/1002', 'TB-772', 150, 630,  'X-ray 1',    25),
    ('CL-0001', 'CATH_LAB',                    'GE',        'Innova IGS',    'IGS-5512',  'G-XR-104333', 'LICENCE',         'TN/LIC/1003', 'TB-773', 125, 1000, 'Cath lab',   47),
    ('CL-0001', 'MAMMOGRAPHY',                 'Hologic',   'Selenia',       'SEL-3301',  'G-XR-104334', 'REGISTRATION',    'TN/REG/1004', 'TB-774', 49,  200,  'Mammo room', 724),
    ('CL-0001', 'MOBILE_PORTABLE_RADIOGRAPHY', 'Allengers', 'MARS 6',        'AL-6009',   NULL,          'APPLIED',         NULL,          NULL,     100, 60,   'ICU',        NULL),
    ('CL-0002', 'FIXED_RADIOGRAPHY',           'Siemens',   'Multix',        'MX-40012',  'G-XR-200411', 'REGISTRATION',    'TN/REG/2001', 'TB-801', 150, 500,  'Room 1',     -40),
    ('CL-0002', 'BMD',                         'GE',        'Lunar Prodigy', 'LP-9921',   'G-XR-200412', 'REGISTRATION',    'TN/REG/2002', NULL,     80,  3,    'Room 2',     12),
    ('CL-0002', 'OPG',                         'Carestream','CS 8100',       'CS-81007',  NULL,          'NOT_YET_APPLIED', NULL,          NULL,     90,  15,   'Room 3',     200),
    ('CL-0003', 'IOPA',                        'Satelec',   'X-Mind',        'XM-1177',   'G-XR-300101', 'REGISTRATION',    'TN/REG/3001', NULL,     70,  8,    'Chair 1',    -2),
    ('CL-0003', 'CBCT',                        'Planmeca',  'ProMax 3D',     'PM3D-045',  'G-XR-300102', 'LICENCE',         'TN/LIC/3002', NULL,     90,  14,   'CBCT room',  NULL),
    ('CL-0004', 'C_ARM',                       'Ziehm',     'Vision',        'ZV-60021',  'G-XR-400301', 'LICENCE',         'KL/LIC/4001', 'TB-910', 120, 20,   'OT 1',       120),
    ('CL-0004', 'MAMMOGRAPHY',                 'Fujifilm',  'Amulet',        'FA-7710',   'G-XR-400302', 'REGISTRATION',    'KL/REG/4002', 'TB-911', 49,  200,  'Mammo',      58),
    ('CL-0005', 'C_ARM',                       'Skanray',   'Skanmobile',    'SK-2201',   NULL,          'APPLIED',         NULL,          NULL,     100, 20,   'OT',         NULL),
    ('CL-0005', 'FIXED_RADIOGRAPHY',           'Allengers', '525',           'AL-525-77', 'G-XR-500101', 'REGISTRATION',    'TN/REG/5001', NULL,     125, 500,  'X-ray',      600))
    AS v (code, modality, make, model, serial, aerb_id, aerb_status, licence, tube, kvp, ma, room, due_in)
JOIN client c ON c.client_code = v.code
CROSS JOIN LATERAL (SELECT (CURRENT_DATE + v.due_in + 1 - make_interval(months => 24))::date AS last_qa) q;

INSERT INTO service_request (request_no, request_date, client_id, priority, status, visit_date, visit_engineer, completed_at, cancel_reason)
SELECT 'BRS/' || to_char(CURRENT_DATE - v.age, 'YY') || '/RN/' || v.num, CURRENT_DATE - v.age, c.id, v.priority, v.status,
       CURRENT_DATE + v.visit_in, v.engineer, CASE WHEN v.status = 'COMPLETED' THEN now() - INTERVAL '3 days' END, v.reason
FROM (VALUES ('0001', 'CL-0001', 20, 'NORMAL', 'COMPLETED',   -5,        'Sample Engineer', NULL),
             ('0002', 'CL-0002', 10, 'URGENT', 'NEW',         NULL::int, NULL,              NULL),
             ('0003', 'CL-0003', 4,  'NORMAL', 'SCHEDULED',   3,         'Sample Engineer', NULL),
             ('0004', 'CL-0004', 6,  'NORMAL', 'IN_PROGRESS', -1,        'Sample Engineer', NULL),
             ('0005', 'CL-0005', 2,  'NORMAL', 'CANCELLED',   NULL,      NULL,              'Client asked to call next month'))
    AS v (num, code, age, priority, status, visit_in, engineer, reason)
JOIN client c ON c.client_code = v.code;

INSERT INTO service_request_item (request_id, equipment_id, service_type, item_status, ulr_no, report_date)
SELECT r.id, e.id, 'QA_TEST', v.item_status, v.ulr, CURRENT_DATE + v.reported
FROM (VALUES ('0001', 'SEL3301',  'REPORT_ISSUED', 'TC000000000000001F', -3),
             ('0002', 'MX40012',  'PENDING',       NULL, NULL::int),
             ('0003', 'XM1177',   'PENDING',       NULL, NULL),
             ('0004', 'ZV60021',  'IN_PROGRESS',   NULL, NULL),
             ('0004', 'FA7710',   'PENDING',       NULL, NULL),
             ('0005', 'SK2201',   'PENDING',       NULL, NULL)) AS v (num, serial, item_status, ulr, reported)
JOIN service_request r ON r.request_no LIKE 'BRS/%/RN/' || v.num
JOIN equipment e ON e.serial_norm = v.serial;

-- Each hospital keeps its first request's number as its one SRF number.
UPDATE client c SET srf_no = r.request_no FROM service_request r WHERE r.client_id = c.id;

UPDATE number_series SET next_number = 7 WHERE series = 'CLIENT';
UPDATE number_series SET next_number = 6 WHERE series = 'REQUEST';

-- Calls, meetings, notes and planned follow-ups for the hospital timeline. One overdue machine gets a reason,
-- the other overdue machines are left without one, so "Add reason" shows.
INSERT INTO client_activity (client_id, equipment_id, kind, activity_date, body, done, created_by)
SELECT c.id, e.id, v.kind, CURRENT_DATE + v.on_day, v.body, v.done, (SELECT min(id) FROM app_user)
FROM (VALUES
    ('CL-0001', NULL, 'CALL', -40, 'Asked about the renewal dates; the RSO prefers weekday visits', TRUE),
    ('CL-0001', NULL, 'MEETING', -18, 'Met the RSO and the biomedical engineer; went through the machines falling due', TRUE),
    ('CL-0001', NULL, 'CALL', 2, 'Call Sample Contact A to confirm the visit', FALSE),
    ('CL-0001', NULL, 'MEETING', 6, 'Visit to collect the signed job card', FALSE),
    ('CL-0002', 'MX-40012', 'NOTE', -5, 'Room under renovation; the hospital asked us to come next week', TRUE)
) AS v (code, serial, kind, on_day, body, done)
JOIN client c ON c.client_code = v.code
LEFT JOIN equipment e ON e.serial_no = v.serial;

INSERT INTO pin_code (pin, office, district, state) VALUES
    ('641001', 'Coimbatore H.O', 'Coimbatore', 'Tamil Nadu'),
    ('641004', 'Peelamedu S.O', 'Coimbatore', 'Tamil Nadu'),
    ('641012', 'Gandhipuram S.O', 'Coimbatore', 'Tamil Nadu'),
    ('641018', 'Coimbatore Central S.O', 'Coimbatore', 'Tamil Nadu'),
    ('641601', 'Tiruppur H.O', 'Tiruppur', 'Tamil Nadu'),
    ('638001', 'Erode H.O', 'Erode', 'Tamil Nadu'),
    ('638011', 'Erode Collectorate S.O', 'Erode', 'Tamil Nadu'),
    ('643001', 'Udhagamandalam H.O', 'The Nilgiris', 'Tamil Nadu'),
    ('678001', 'Palakkad H.O', 'Palakkad', 'Kerala'),
    ('636001', 'Salem H.O', 'Salem', 'Tamil Nadu');
