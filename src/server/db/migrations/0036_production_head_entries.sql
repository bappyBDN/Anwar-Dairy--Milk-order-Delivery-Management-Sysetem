-- Production Head data entry: one table for every non-ledger entry type.
--
-- Collections (the revenue ledger) and expenses already have their own tables from 0035, so they
-- are not here. Everything else the "Data entry" hub records -- milk production, product output,
-- sales, herd movements, beef animals, land, silage sites, silage batches and fund/cash entries --
-- lands in one table, each row carrying its kind and a typed JSON payload.
create table production_head_entries (
  id         bigint generated always as identity primary key,
  kind       text not null check (kind in
             ('production','output','sales','herd','cattle','land','site','batch','fund')),
  data       jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index production_head_entries_kind_idx on production_head_entries (kind);
