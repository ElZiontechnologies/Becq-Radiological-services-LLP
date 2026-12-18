-- Office / Report Staff (PRD roles): enter the readings of any booked visit from the field engineer's test sheet and
-- submit the report. They need no assignment, and never review or sign a report.
ALTER TABLE app_user DROP CONSTRAINT app_user_role_valid;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_valid
    CHECK (role IN ('ADMIN', 'TECHNICAL_MANAGER', 'QUALITY_MANAGER', 'ENGINEER', 'REPORT_STAFF', 'ACCOUNTS', 'VIEWER'));
ALTER TABLE role DROP CONSTRAINT role_base_valid;
ALTER TABLE role ADD CONSTRAINT role_base_valid
    CHECK (base_role IN ('ADMIN', 'TECHNICAL_MANAGER', 'QUALITY_MANAGER', 'ENGINEER', 'REPORT_STAFF', 'ACCOUNTS', 'VIEWER'));

-- A custom role may already have the name.
INSERT INTO role (key, name, base_role, built_in)
SELECT 'REPORT_STAFF',
       CASE WHEN EXISTS (SELECT 1 FROM role WHERE lower(name) = 'office / report staff')
            THEN 'Office / Report Staff (built-in)' ELSE 'Office / Report Staff' END,
       'REPORT_STAFF', true;

INSERT INTO role_permission (role_id, module, action)
SELECT r.id, p.module, p.action
FROM role r
CROSS JOIN (VALUES ('qa', 'VIEW'), ('qa', 'CREATE'), ('qa', 'UPDATE'), ('qa', 'EXPORT'), ('reports', 'VIEW'),
                   ('reports', 'EXPORT'), ('client-dashboard', 'VIEW'), ('equipment-register', 'VIEW'),
                   ('service', 'VIEW')) AS p (module, action)
WHERE r.built_in AND r.base_role = 'REPORT_STAFF';

-- Report staff share the queue with the other testers (PRD section 9).
DROP POLICY qa_report_read ON qa_report;
DROP POLICY qa_report_add ON qa_report;
DROP POLICY qa_report_change ON qa_report;

CREATE POLICY qa_report_read ON qa_report FOR SELECT USING (
    app_current_role() IS NULL
    OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER', 'REPORT_STAFF')
    OR status IN ('ISSUED', 'SUPERSEDED'));

CREATE POLICY qa_report_add ON qa_report FOR INSERT WITH CHECK (
    app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER', 'REPORT_STAFF'));

CREATE POLICY qa_report_change ON qa_report FOR UPDATE USING (
    app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER', 'REPORT_STAFF'));
