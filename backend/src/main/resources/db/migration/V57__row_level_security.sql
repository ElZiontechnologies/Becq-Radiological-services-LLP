-- Row-level security on work tasks, Scheduler visits, QA reports and the Accounts records. The policies copy the row
-- rules the Java code already applies, so the database refuses the same rows even if a query forgets them.
--
-- The application sets app.user_id and app.role on every connection it takes (rls.RowSecurityDataSource). When they
-- are empty (start-up, migrations, scheduled jobs, public links) every row is allowed: only signed-in users are
-- narrowed. app.role is the user's base role (app_user.role), the one the module checks use.
--
-- FORCE makes the policies apply to the table owner too, which is the application's own database user. A superuser
-- is never subject to row-level security: the application must connect as an ordinary (non-superuser) role.

CREATE FUNCTION app_current_user_id() RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.user_id', true), '')::bigint
$$;

CREATE FUNCTION app_current_role() RETURNS text LANGUAGE sql STABLE AS $$
    SELECT NULLIF(current_setting('app.role', true), '')
$$;

-- ---------- work_task (Staff Management) ----------
-- Managers (Admin, Technical Manager) see and change all work. Accounts books and cancels visits in the Scheduler,
-- which moves or removes the visit's task, so it reaches tasks that belong to a visit. Everyone else reaches only the
-- work assigned to them (My work: start, complete).

ALTER TABLE work_task ENABLE ROW LEVEL SECURITY;
ALTER TABLE work_task FORCE ROW LEVEL SECURITY;

CREATE POLICY work_task_read ON work_task FOR SELECT USING (
    app_current_role() IS NULL
    OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER')
    OR (app_current_role() = 'ACCOUNTS' AND visit_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM staff s WHERE s.id = work_task.assignee_id AND s.user_id = app_current_user_id()));

CREATE POLICY work_task_add ON work_task FOR INSERT WITH CHECK (
    app_current_role() IS NULL
    OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER')
    OR (app_current_role() = 'ACCOUNTS' AND visit_id IS NOT NULL));

CREATE POLICY work_task_change ON work_task FOR UPDATE USING (
    app_current_role() IS NULL
    OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER')
    OR (app_current_role() = 'ACCOUNTS' AND visit_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM staff s WHERE s.id = work_task.assignee_id AND s.user_id = app_current_user_id()));

CREATE POLICY work_task_remove ON work_task FOR DELETE USING (
    app_current_role() IS NULL
    OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER')
    OR (app_current_role() = 'ACCOUNTS' AND visit_id IS NOT NULL));

-- ---------- visit (Scheduler) ----------
-- Engineers see only their own visits, and visits with no engineer yet (shown on the client's timeline). Every
-- other role reads every visit, as the Scheduler, the ULR register and Reports do today. Only the roles that book
-- (Admin, Technical Manager, Accounts) add or change visits.

ALTER TABLE visit ENABLE ROW LEVEL SECURITY;
ALTER TABLE visit FORCE ROW LEVEL SECURITY;

CREATE POLICY visit_read ON visit FOR SELECT USING (
    app_current_role() IS NULL
    OR app_current_role() <> 'ENGINEER'
    OR engineer_id = app_current_user_id()
    OR engineer_id IS NULL);

CREATE POLICY visit_add ON visit FOR INSERT WITH CHECK (
    app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ACCOUNTS'));

CREATE POLICY visit_change ON visit FOR UPDATE USING (
    app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ACCOUNTS'));

CREATE POLICY visit_remove ON visit FOR DELETE USING (
    app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ACCOUNTS'));

-- ---------- qa_report (QA Testing and Reports) ----------
-- Testers (Admin, Technical Manager, QA Engineer) see every report; other roles see issued ones (and the issued
-- reports they replaced). Only testers write reports.

ALTER TABLE qa_report ENABLE ROW LEVEL SECURITY;
ALTER TABLE qa_report FORCE ROW LEVEL SECURITY;

CREATE POLICY qa_report_read ON qa_report FOR SELECT USING (
    app_current_role() IS NULL
    OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER')
    OR status IN ('ISSUED', 'SUPERSEDED'));

CREATE POLICY qa_report_add ON qa_report FOR INSERT WITH CHECK (
    app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER'));

CREATE POLICY qa_report_change ON qa_report FOR UPDATE USING (
    app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER'));

CREATE POLICY qa_report_remove ON qa_report FOR DELETE USING (
    app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'TECHNICAL_MANAGER', 'ENGINEER'));

-- ---------- Accounts ----------
-- Admin and Accounts keep the books; the Technical Manager may look (AccountsAccess). Nobody else reaches them.

DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['invoice', 'invoice_line', 'invoice_note', 'receipt', 'advance_adjustment', 'quotation',
                             'quotation_line', 'expense'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
        EXECUTE format($p$CREATE POLICY %I ON %I FOR SELECT USING (
            app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'ACCOUNTS', 'TECHNICAL_MANAGER'))$p$,
            t || '_read', t);
        EXECUTE format($p$CREATE POLICY %I ON %I FOR INSERT WITH CHECK (
            app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'ACCOUNTS'))$p$, t || '_add', t);
        EXECUTE format($p$CREATE POLICY %I ON %I FOR UPDATE USING (
            app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'ACCOUNTS'))$p$, t || '_change', t);
        EXECUTE format($p$CREATE POLICY %I ON %I FOR DELETE USING (
            app_current_role() IS NULL OR app_current_role() IN ('ADMIN', 'ACCOUNTS'))$p$, t || '_remove', t);
    END LOOP;
END
$$;
