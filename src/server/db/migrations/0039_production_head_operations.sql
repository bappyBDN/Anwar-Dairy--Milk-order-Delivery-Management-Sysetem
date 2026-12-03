-- Production Head: a proper table for everything the Data entry forms record, so the farm and
-- finance pages (sales, products, silage, fund & cash, books, costing, P&L, receipts, audit,
-- forecast, settings) read normalized rows instead of the free-form JSON of 0036.
--
-- Same rules as 0037 / 0038: names live in lookup tables matched by ph_name_key and records hold
-- their ids, so renaming a product, channel, category, project, herd group or crop renames it
-- everywhere. Money is numeric(14,2); dates are plain dates.

-- 1. Projects (Dairy, Beef fattening, ...) that expenses and funds are booked to.
create table production_head_projects (
  id         int generated always as identity primary key,
  name       text not null check (length(btrim(name)) between 1 and 60),
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
create unique index production_head_projects_name_key on production_head_projects (ph_name_key(name));
insert into production_head_projects (name, sort_order) values
  ('Dairy', 1), ('Beef fattening', 2), ('Silage', 3), ('Crops & poultry', 4), ('General', 5);

-- 2. Product details: the unit it is counted in and, for dairy products, the litres of milk one
--    unit takes. Common farm products join the list (reference names, not records).
alter table production_head_products
  add column unit          text not null default '' check (length(unit) <= 12),
  add column milk_per_unit numeric(8,3) check (milk_per_unit >= 0);
insert into production_head_products (name, sort_order) values
  ('Ghee', 4), ('Vegetables', 5), ('Eggs', 6), ('Silage', 7), ('Manure', 8), ('Beef cattle', 9)
on conflict do nothing;
update production_head_products set unit = 'L'    where ph_name_key(name) in ('milk', 'matha');
update production_head_products set unit = 'kg'
  where ph_name_key(name) in ('yogurt', 'ghee', 'vegetables', 'silage', 'manure');
update production_head_products set unit = 'pcs'  where ph_name_key(name) = 'eggs';
update production_head_products set unit = 'head' where ph_name_key(name) = 'beef cattle';
update production_head_products set milk_per_unit = 1.0 where ph_name_key(name) = 'yogurt';
update production_head_products set milk_per_unit = 0.6 where ph_name_key(name) = 'matha';
update production_head_products set milk_per_unit = 22  where ph_name_key(name) = 'ghee';

insert into production_head_channels (name, sort_order) values ('Online / QR', 3), ('Farm gate', 4)
on conflict do nothing;

-- 3. Expense categories say whether they are capital (an animal or a machine bought) rather than
--    a running cost, so profit and cost per litre leave them out.
alter table production_head_expense_categories
  add column is_capital boolean not null default false;
update production_head_expense_categories set is_capital = true
where ph_name_key(name) in ('livestock purchase', 'dairy cow purchase',
                            'beef fattening cattle purchase', 'chopping machine purchase');

-- 4. Default selling rates: per product, optionally per channel.
create table production_head_rates (
  product_id int not null references production_head_products (id) on delete cascade,
  channel_id int references production_head_channels (id) on delete cascade,
  rate       numeric(12,2) not null check (rate >= 0),
  updated_at timestamptz not null default now()
);
create unique index production_head_rates_key
  on production_head_rates (product_id, coalesce(channel_id, 0));

-- 5. Farm and forecast parameters (values the code doesn't find here use its defaults).
create table production_head_settings (
  key        text primary key check (key in ('parameters', 'forecast')),
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- 6. Daily milk and land records gain the fields the entry forms carry.
alter table production_head_milk_production
  add column note text not null default '' check (length(note) <= 500);
alter table production_head_land_plots
  add column project text not null default '' check (length(project) <= 120),
  add column season  text not null default '' check (length(season) <= 40),
  add column note    text not null default '' check (length(note) <= 500);

-- 7. Product production: yogurt, matha, ghee, vegetables, eggs made or harvested.
create table production_head_product_output (
  id         bigint generated always as identity primary key,
  made_on    date not null,
  product_id int not null references production_head_products (id),
  quantity   numeric(12,2) not null check (quantity > 0),
  milk_l     numeric(12,2) not null default 0 check (milk_l >= 0),
  batch_no   text not null default '' check (length(batch_no) <= 60),
  note       text not null default '' check (length(note) <= 500),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index production_head_product_output_day_idx on production_head_product_output (made_on);
create index production_head_product_output_product_idx on production_head_product_output (product_id);

-- 8. Sales register: quantity x rate. A sale is paid when paid_on is set (on the day for cash
--    sales, later when a credit customer pays); cash is in hand until deposited_on.
create table production_head_sales (
  id           bigint generated always as identity primary key,
  sold_on      date not null,
  channel_id   int not null references production_head_channels (id),
  product_id   int not null references production_head_products (id),
  quantity     numeric(12,2) not null check (quantity > 0),
  rate         numeric(12,2) not null check (rate >= 0),
  paid_on      date,
  method       text check (method in ('Cash', 'Bank', 'bKash / Nagad')),
  deposited_on date,
  customer     text not null default '' check (length(customer) <= 120),
  note         text not null default '' check (length(note) <= 500),
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((paid_on is null) = (method is null)),
  check (paid_on is null or paid_on >= sold_on),
  check (deposited_on is null or (method = 'Cash' and deposited_on >= paid_on))
);
create index production_head_sales_day_idx on production_head_sales (sold_on);
create index production_head_sales_product_idx on production_head_sales (product_id);
create index production_head_sales_channel_idx on production_head_sales (channel_id);

-- 9. Other income: money received that isn't a sale (farm visits, training fees, ...).
create table production_head_other_income (
  id           bigint generated always as identity primary key,
  received_on  date not null,
  amount       numeric(14,2) not null check (amount > 0),
  method       text not null check (method in ('Cash', 'Bank', 'bKash / Nagad')),
  deposited_on date,
  source       text not null default '' check (length(source) <= 120),
  reference    text not null default '' check (length(reference) <= 120),
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (deposited_on is null or (method = 'Cash' and deposited_on >= received_on))
);
create index production_head_other_income_day_idx on production_head_other_income (received_on);

-- 10. Expense vouchers: each payment, tagged with project and optionally product.
create table production_head_expense_vouchers (
  id          bigint generated always as identity primary key,
  spent_on    date not null,
  category_id int not null references production_head_expense_categories (id),
  project_id  int not null references production_head_projects (id),
  product_id  int references production_head_products (id),
  amount      numeric(14,2) not null check (amount > 0),
  vendor      text not null default '' check (length(vendor) <= 120),
  method      text not null check (method in ('Cash', 'Bank', 'bKash / Nagad', 'On credit')),
  note        text not null default '' check (length(note) <= 500),
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index production_head_expense_vouchers_day_idx on production_head_expense_vouchers (spent_on);
create index production_head_expense_vouchers_category_idx
  on production_head_expense_vouchers (category_id);
create index production_head_expense_vouchers_project_idx
  on production_head_expense_vouchers (project_id);
create index production_head_expense_vouchers_product_idx
  on production_head_expense_vouchers (product_id);

-- 11. Fund & cash entries: fund from Finance / HQ, remittances, transfers, asset purchases,
--     supplier payments, loans and opening balances.
create table production_head_funds (
  id         bigint generated always as identity primary key,
  entry_on   date not null,
  entry_type text not null check (entry_type in ('fundIn', 'fundReturn', 'transfer', 'supplierPay',
                                                 'assetBuy', 'loanIn', 'loanRepay', 'opening')),
  amount     numeric(14,2) not null check (amount > 0),
  account    text not null check (account in ('Cash', 'Bank', 'bKash / Nagad',
                                              'Livestock (at cost)', 'Fixed assets')),
  to_account text check (to_account in ('Cash', 'Bank', 'bKash / Nagad')),
  project_id int references production_head_projects (id),
  party      text not null default '' check (length(party) <= 120),
  reference  text not null default '' check (length(reference) <= 120),
  note       text not null default '' check (length(note) <= 500),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((entry_type = 'transfer') = (to_account is not null)),
  check (to_account is distinct from account),
  check (entry_type = 'opening' or account in ('Cash', 'Bank', 'bKash / Nagad'))
);
create index production_head_funds_day_idx on production_head_funds (entry_on);
create index production_head_funds_project_idx on production_head_funds (project_id);

-- 12. Herd movements: buys, births, sales, deaths and status changes, one line per herd group.
create table production_head_herd_movements (
  id         bigint generated always as identity primary key,
  moved_on   date not null,
  action     text not null check (action in ('Opening stock', 'Buy', 'New born', 'Sale', 'Death',
                                             'Status change')),
  amount     numeric(14,2) not null default 0 check (amount >= 0),
  note       text not null default '' check (length(note) <= 500),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index production_head_herd_movements_day_idx on production_head_herd_movements (moved_on);
create table production_head_herd_movement_lines (
  movement_id bigint not null references production_head_herd_movements (id) on delete cascade,
  group_id    int not null references production_head_herd_groups (id),
  change      int not null check (change <> 0),
  primary key (movement_id, group_id)
);
create index production_head_herd_movement_lines_group_idx
  on production_head_herd_movement_lines (group_id);

-- 13. Beef fattening register and weighings.
create table production_head_cattle (
  id          bigint generated always as identity primary key,
  tag         text not null check (length(btrim(tag)) between 1 and 40),
  breed       text not null default '' check (length(breed) <= 60),
  bought_on   date not null,
  buy_kg      numeric(8,1) not null check (buy_kg > 0),
  buy_price   numeric(14,2) not null check (buy_price >= 0),
  pay_from    text check (pay_from in ('Cash', 'Bank', 'bKash / Nagad', 'On credit')),
  add_to_herd boolean not null default false,
  sold_on     date,
  sale_price  numeric(14,2) check (sale_price > 0),
  sale_method text check (sale_method in ('Cash', 'Bank', 'bKash / Nagad')),
  buyer       text not null default '' check (length(buyer) <= 120),
  created_by  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  check ((sold_on is null) = (sale_price is null) and (sold_on is null) = (sale_method is null)),
  check (sold_on is null or sold_on >= bought_on)
);
create unique index production_head_cattle_tag_key on production_head_cattle (ph_name_key(tag));
create table production_head_cattle_weighings (
  cattle_id  bigint not null references production_head_cattle (id) on delete cascade,
  weighed_on date not null,
  kg         numeric(8,1) not null check (kg > 0),
  primary key (cattle_id, weighed_on)
);

-- 14. Silage: sites (planned area and costs) and batches (pits / bag lots).
create table production_head_silage_sites (
  id         bigint generated always as identity primary key,
  name       text not null check (length(btrim(name)) between 1 and 120),
  district   text not null default '' check (length(district) <= 120),
  bigha      numeric(10,2) not null check (bigha > 0),
  yield_mt   numeric(8,2) not null check (yield_mt >= 0),
  cult_cost  numeric(12,2) not null check (cult_cost >= 0),
  proc_cost  numeric(12,2) not null check (proc_cost >= 0),
  crop_id    int references production_head_crops (id),
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index production_head_silage_sites_name_key
  on production_head_silage_sites (ph_name_key(name));
create table production_head_silage_batches (
  id           bigint generated always as identity primary key,
  site_id      bigint not null references production_head_silage_sites (id),
  sealed_on    date not null,
  green_kg     numeric(12,1) check (green_kg > 0),
  silage_kg    numeric(12,1) not null check (silage_kg > 0),
  pit          text not null check (length(btrim(pit)) between 1 and 60),
  ferment_days int not null default 30 check (ferment_days between 1 and 365),
  opened_on    date,
  loss_kg      numeric(12,1) not null default 0 check (loss_kg >= 0),
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (opened_on is null or opened_on >= sealed_on),
  check (loss_kg <= silage_kg),
  check (opened_on is not null or loss_kg = 0)
);
create index production_head_silage_batches_site_idx on production_head_silage_batches (site_id);

-- 15. Receipts and vouchers: one file per record, kept in the database.
create table production_head_receipts (
  id          bigint generated always as identity primary key,
  voucher_id  bigint unique references production_head_expense_vouchers (id) on delete cascade,
  fund_id     bigint unique references production_head_funds (id) on delete cascade,
  sale_id     bigint unique references production_head_sales (id) on delete cascade,
  income_id   bigint unique references production_head_other_income (id) on delete cascade,
  file_name   text not null check (length(file_name) between 1 and 200),
  mime_type   text not null check (mime_type in ('image/jpeg', 'image/png', 'image/webp',
                                                 'application/pdf')),
  byte_size   int not null check (byte_size between 1 and 4194304),
  content     bytea not null,
  uploaded_by text,
  uploaded_at timestamptz not null default now(),
  check (num_nonnulls(voucher_id, fund_id, sale_id, income_id) = 1)
);

-- 16. Audit trail: who created, changed or deleted what, with the old and new values.
create table production_head_audit (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  user_id     text,
  user_name   text not null default '',
  action      text not null check (action in ('Created', 'Updated', 'Deleted', 'Imported')),
  record_kind text not null,
  record_id   bigint,
  label       text not null default '',
  changes     jsonb not null default '[]'::jsonb
);
create index production_head_audit_at_idx on production_head_audit (at desc);

-- 17. The free-form entries table of 0036 is replaced by the tables above. It was never filled in
--     production; keep any rows a test database has, under a name nothing reads.
do $$
begin
  if exists (select 1 from production_head_entries) then
    alter table production_head_entries rename to production_head_entries_0036;
  else
    drop table production_head_entries;
  end if;
end $$;
