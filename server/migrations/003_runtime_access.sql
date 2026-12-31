-- Login provisioning belongs to the host. Never grant access to an inferred role.
-- A single-owner native installation leaves this setting empty.
DO $access$
DECLARE
  app text := nullif(current_setting('you.runtime_role', true), '');
BEGIN
  IF app IS NULL THEN RETURN; END IF;
  IF app = current_user OR NOT EXISTS (
    SELECT 1 FROM pg_roles WHERE rolname=app AND rolcanlogin AND
      NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'Provide a separate unprivileged runtime login';
  END IF;
  EXECUTE format('GRANT USAGE ON SCHEMA you TO %I', app);
  EXECUTE format('GRANT SELECT ON ALL TABLES IN SCHEMA you TO %I', app);
  EXECUTE format('GRANT INSERT, UPDATE, DELETE ON
    you.settings, you.review_schedule, you.category_styles, you.categories,
    you.goals, you.goal_versions, you.fields, you.field_versions, you.rules,
    you.charts, you.entries, you.daily_checkins, you.journal, you.letters,
    you.reviews, you.review_goals, you.review_checkins, you.review_answers,
    you.drafts, you.draft_values, you.draft_answers TO %I', app);
END
$access$;
