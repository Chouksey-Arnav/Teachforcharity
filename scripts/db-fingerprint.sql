-- One fingerprint per part of the schema, to prove a database matches supabase/migrations.
-- Read-only: run it on production and on a fresh local stack (npx supabase start) and compare.
-- Any row that differs is drift. To find what differs, end with this instead of the last select, on both:
--   select name, md5(def) from items where part = 'functions' order by name;
-- Left out on purpose: whole-line comments, and rls_auto_enable(), which Supabase itself added to production.
-- It covers structure and access, not rows (settings, instruments, message templates) or dashboard settings.
with items as (
  select 'functions' as part, p.oid::regprocedure::text as name,
         regexp_replace(regexp_replace(pg_get_functiondef(p.oid), '^\s*--[^\n]*$', '', 'gn'), '\s+', ' ', 'g') as def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and p.oid::regprocedure::text <> 'rls_auto_enable()'
  union all
  select 'function access', p.oid::regprocedure::text,
         concat_ws(',', has_function_privilege('anon', p.oid, 'execute'), has_function_privilege('authenticated', p.oid, 'execute'), has_function_privilege('service_role', p.oid, 'execute'))
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and p.oid::regprocedure::text <> 'rls_auto_enable()'
  union all
  select 'columns', c.oid::regclass || '.' || a.attname,
         concat_ws(' ', format_type(a.atttypid, a.atttypmod), a.attnotnull, pg_get_expr(d.adbin, d.adrelid))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef d on d.adrelid = c.oid and d.adnum = a.attnum
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'm', 'p')
  union all
  select 'column access', c.oid::regclass || '.' || a.attname,
         (select string_agg(r || ':' || v || ':' || has_column_privilege(r, c.oid, a.attnum, v), ',' order by r, v)
          from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['select', 'insert', 'update']) v)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'v', 'm', 'p')
  union all
  select 'table security', c.oid::regclass::text, c.relrowsecurity::text || (select string_agg(':' || has_table_privilege(r, c.oid, 'delete'), '' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)
  from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')
  union all
  select 'policies', schemaname || '.' || tablename || ': ' || policyname, concat_ws(' ', permissive, roles::text, cmd, qual, with_check)
  from pg_policies where schemaname in ('public', 'private', 'storage', 'realtime')
  union all
  select 'triggers', t.tgrelid::regclass || ': ' || t.tgname, pg_get_triggerdef(t.oid) || t.tgenabled::text
  from pg_trigger t join pg_proc p on p.oid = t.tgfoid join pg_namespace n on n.oid = p.pronamespace
  where not t.tgisinternal and n.nspname in ('public', 'private')
  union all
  select 'constraints', c.conrelid::regclass || ': ' || c.conname, pg_get_constraintdef(c.oid)
  from pg_constraint c join pg_namespace n on n.oid = c.connamespace where n.nspname in ('public', 'private') and c.contype <> 'n' and c.conrelid <> 0
  union all
  select 'indexes', schemaname || '.' || indexname, indexdef from pg_indexes where schemaname in ('public', 'private')
  union all
  select 'views', schemaname || '.' || viewname, regexp_replace(definition, '\s+', ' ', 'g') from pg_views where schemaname in ('public', 'private', 'overview')
  union all
  select 'enums', t.oid::regtype::text, string_agg(e.enumlabel, ',' order by e.enumsortorder)
  from pg_type t join pg_enum e on e.enumtypid = t.oid join pg_namespace n on n.oid = t.typnamespace where n.nspname in ('public', 'private') group by t.oid
  union all
  select 'default access', pg_get_userbyid(a.defaclrole) || ' ' || a.defaclobjtype::text,
         (select string_agg(x::text, ',' order by x::text) from unnest(a.defaclacl) x)
  from pg_default_acl a join pg_namespace n on n.oid = a.defaclnamespace where n.nspname in ('public', 'private') and pg_get_userbyid(a.defaclrole) = 'postgres'
  union all
  select 'live updates', schemaname || '.' || tablename, coalesce(rowfilter, '') from pg_publication_tables where pubname = 'supabase_realtime'
  union all
  select 'file storage', id, concat_ws(' ', public, file_size_limit, allowed_mime_types::text) from storage.buckets
  union all
  select 'scheduled jobs', jobname, schedule || ' ' || regexp_replace(btrim(command), '\s+', ' ', 'g') || ' ' || active from cron.job
)
select part, count(*) as things, md5(string_agg(name || '=' || coalesce(def, ''), E'\n' order by name collate "C")) as fingerprint
from items group by part order by part;
