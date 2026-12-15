-- Apply the revised weekly timetable once. Preserve every dated exception.
-- Explicit business change: replaces the weekly pattern, including staff edits.
-- Re-running this migration will not overwrite subsequent admin changes.
begin;
update public.restaurant_schedule
set data = jsonb_set(data, '{weekly}', '[{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"21:00","secondCloses":"23:30"},{"closed":true,"opens":"","closes":"","secondOpens":"","secondCloses":""},{"closed":false,"opens":"16:00","closes":"21:00","secondOpens":"","secondCloses":""},{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"","secondCloses":""},{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"21:00","secondCloses":"23:30"},{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"21:00","secondCloses":"23:30"},{"closed":false,"opens":"12:30","closes":"21:00","secondOpens":"21:00","secondCloses":"23:30"}]'::jsonb),
    revision = revision + 1,
    updated_at = now()
where id = 1 and not exists (
  select 1 from public.app_schema_versions where version = '2026-12-16-service-hours-v1'
);
insert into public.app_schema_versions(version, description)
values ('2026-12-16-service-hours-v1', 'Tuesday 16-21, Wednesday 12:30-21, Thursday-Sunday 12:30-21 and 21-23:30; Monday closed')
on conflict (version) do nothing;
commit;
