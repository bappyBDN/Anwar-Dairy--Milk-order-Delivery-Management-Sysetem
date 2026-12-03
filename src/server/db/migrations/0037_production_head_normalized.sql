-- Production Head: normalised lookups, duplicate-proof ledgers and an upload history.
--
-- 0035 stored product, channel and expense category as free text on every ledger row, so
-- "Feed & fodder" and "feed & fodder " were two categories and nothing stopped the same line from
-- being saved twice. From here on:
--   * products, channels and expense categories each live in their own table, and the ledgers
--     point at them by id. A new category is one row there; renaming it renames it everywhere.
--   * names are unique by a forgiving key (case, spacing, en/em dashes and a trailing "…" are
--     ignored), so an Excel file spelling a name slightly differently reuses the existing row.
--   * a collection line is unique by (day, product, channel, amount, occurrence). `occurrence`
--     numbers identical lines on one day (1, 2, ...), so two genuine equal sales survive while
--     uploading the same ledger again -- or a second file repeating it -- adds nothing.
--   * an expense is one total per category per month, so a re-upload updates it in place.
--   * every upload is recorded in production_head_imports, and rows remember which upload (or
--     which person) wrote them.

-- 1. The name key shared by the three lookup tables.
create function ph_name_key(name text) returns text
language sql immutable parallel safe
as $$
  select lower(btrim(regexp_replace(
    regexp_replace(translate(name, '–—', '--'), '(…|\.\.\.)', '', 'g'),
    '\s+', ' ', 'g')))
$$;

-- 2. Lookup tables.
create table production_head_products (
  id         int generated always as identity primary key,
  name       text not null check (length(btrim(name)) between 1 and 60),
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
create unique index production_head_products_name_key on production_head_products (ph_name_key(name));

create table production_head_channels (
  id         int generated always as identity primary key,
  name       text not null check (length(btrim(name)) between 1 and 60),
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
create unique index production_head_channels_name_key on production_head_channels (ph_name_key(name));

create table production_head_expense_categories (
  id         int generated always as identity primary key,
  name       text not null check (length(btrim(name)) between 1 and 120),
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
create unique index production_head_expense_categories_name_key
  on production_head_expense_categories (ph_name_key(name));

-- 3. Upload history: one row per file imported.
create table production_head_imports (
  id                   bigint generated always as identity primary key,
  file_name            text not null check (length(btrim(file_name)) between 1 and 255),
  file_sha256          text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  sheets               text[] not null default '{}',
  collections_added    int not null default 0,
  collections_skipped  int not null default 0,
  expenses_added       int not null default 0,
  expenses_updated     int not null default 0,
  expenses_unchanged   int not null default 0,
  imported_by          text not null,
  imported_by_name     text not null,
  imported_at          timestamptz not null default now()
);
create index production_head_imports_at_idx on production_head_imports (imported_at desc);
create index production_head_imports_sha_idx on production_head_imports (file_sha256);

-- 4. Fill the lookups from what is already stored, then the standard lists.
insert into production_head_products (name)
  select distinct on (ph_name_key(product)) btrim(product)
  from production_head_collections order by ph_name_key(product), id
  on conflict do nothing;
insert into production_head_products (name) values ('Milk'), ('Yogurt'), ('Matha')
  on conflict do nothing;
update production_head_products set sort_order = case ph_name_key(name)
  when 'milk' then 1 when 'yogurt' then 2 when 'matha' then 3 else sort_order end;

insert into production_head_channels (name)
  select distinct on (ph_name_key(channel)) btrim(channel)
  from production_head_collections order by ph_name_key(channel), id
  on conflict do nothing;
insert into production_head_channels (name) values ('Factory'), ('HQ')
  on conflict do nothing;
update production_head_channels set sort_order = case ph_name_key(name)
  when 'factory' then 1 when 'hq' then 2 else sort_order end;

insert into production_head_expense_categories (name)
  select distinct on (ph_name_key(category)) btrim(category)
  from production_head_expenses order by ph_name_key(category), id
  on conflict do nothing;
insert into production_head_expense_categories (name) values
  ('Feed & fodder'), ('Medicine & vaccine'), ('Labour & salary'), ('Utilities'), ('Transport'),
  ('Repair & maintenance'), ('Packaging'), ('Ingredients (sugar, culture…)'),
  ('Seeds & fertilizer'), ('Silage – cultivation'), ('Silage – processing'), ('Office & admin'),
  ('Livestock purchase'), ('Other')
  on conflict do nothing;

-- 5. Collections: point at the lookups and number identical lines.
alter table production_head_collections
  add column product_id int references production_head_products (id),
  add column channel_id int references production_head_channels (id),
  add column occurrence int,
  add column import_id  bigint references production_head_imports (id) on delete set null,
  add column created_by text,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();

update production_head_collections c set product_id = p.id
  from production_head_products p where ph_name_key(p.name) = ph_name_key(c.product);
update production_head_collections c set channel_id = ch.id
  from production_head_channels ch where ph_name_key(ch.name) = ph_name_key(c.channel);
update production_head_collections c set occurrence = r.n
  from (
    select id, row_number() over (
      partition by collected_on, product_id, channel_id, amount order by id) as n
    from production_head_collections
  ) r
  where c.id = r.id;

alter table production_head_collections
  alter column product_id set not null,
  alter column channel_id set not null,
  alter column occurrence set not null,
  add constraint production_head_collections_occurrence_check check (occurrence >= 1),
  add constraint production_head_collections_line_key
    unique (collected_on, product_id, channel_id, amount, occurrence),
  drop column product,
  drop column channel;
create index production_head_collections_product_idx on production_head_collections (product_id);
create index production_head_collections_channel_idx on production_head_collections (channel_id);
create index production_head_collections_import_idx on production_head_collections (import_id);

-- 6. Expenses: one total per category per month.
alter table production_head_expenses
  add column category_id int references production_head_expense_categories (id),
  add column import_id   bigint references production_head_imports (id) on delete set null,
  add column created_by  text,
  add column created_at  timestamptz not null default now(),
  add column updated_at  timestamptz not null default now();

update production_head_expenses e set category_id = c.id
  from production_head_expense_categories c where ph_name_key(c.name) = ph_name_key(e.category);
update production_head_expenses set expense_month = date_trunc('month', expense_month)::date;

-- Rows saved twice for the same category and month: an exact repeat is dropped; lines with
-- different amounts are added together into the first one, so no money disappears.
delete from production_head_expenses e
  using production_head_expenses keep
  where keep.expense_month = e.expense_month and keep.category_id = e.category_id
    and keep.amount = e.amount and keep.id < e.id;
with g as (
  select min(id) as keep_id, sum(amount) as total, expense_month, category_id
  from production_head_expenses group by expense_month, category_id having count(*) > 1
)
update production_head_expenses e set amount = g.total from g where e.id = g.keep_id;
delete from production_head_expenses e
  using production_head_expenses keep
  where keep.expense_month = e.expense_month and keep.category_id = e.category_id
    and keep.id < e.id;

alter table production_head_expenses
  alter column category_id set not null,
  add constraint production_head_expenses_month_check
    check (expense_month = date_trunc('month', expense_month)::date),
  add constraint production_head_expenses_month_category_key unique (expense_month, category_id),
  drop column category;
create index production_head_expenses_category_idx on production_head_expenses (category_id);
create index production_head_expenses_import_idx on production_head_expenses (import_id);
