-- Production Head workspace: role, and the revenue & expense data supplied
-- for Anwar Organic (category-wise revenue Sep-Nov 2026 and expense Nov 2026).

-- 1. Production Head joins the role set.
alter table user_roles drop constraint user_roles_role_check;
alter table user_roles add constraint user_roles_role_check check (role in
  ('employee','factory_operator','head_office_coordinator','system_admin','super_admin','production_head'));
alter table sessions drop constraint sessions_active_role_check;
alter table sessions add constraint sessions_active_role_check check (active_role in
  ('employee','factory_operator','head_office_coordinator','system_admin','super_admin','production_head'));
alter table invitations drop constraint invitations_role_check;
alter table invitations add constraint invitations_role_check check (role in
  ('factory_operator','head_office_coordinator','system_admin','super_admin','production_head'));

-- 2. Revenue collection ledger (one row per day, product and channel).
create table production_head_collections (
  id           bigint generated always as identity primary key,
  collected_on date not null,
  product      text not null,
  channel      text not null,
  amount       numeric(14,2) not null check (amount >= 0)
);
create index production_head_collections_date_idx on production_head_collections (collected_on);

-- 3. Category-wise expense totals, one row per category per month.
create table production_head_expenses (
  id            bigint generated always as identity primary key,
  expense_month date not null,
  category      text not null,
  amount        numeric(14,2) not null check (amount >= 0)
);
create index production_head_expenses_month_idx on production_head_expenses (expense_month);

-- 4. Seed data (supplied reports).
insert into production_head_collections (collected_on, product, channel, amount) values
  ('2026-09-08', 'Milk', 'HQ', 16050),
  ('2026-09-10', 'Milk', 'HQ', 16300),
  ('2026-09-13', 'Milk', 'HQ', 13100),
  ('2026-09-15', 'Milk', 'HQ', 7600),
  ('2026-09-17', 'Milk', 'HQ', 12700),
  ('2026-09-20', 'Milk', 'Factory', 4565),
  ('2026-09-20', 'Milk', 'HQ', 9500),
  ('2026-09-22', 'Milk', 'Factory', 4270),
  ('2026-09-22', 'Milk', 'HQ', 11800),
  ('2026-09-23', 'Milk', 'Factory', 1935),
  ('2026-09-24', 'Milk', 'Factory', 4970),
  ('2026-09-24', 'Milk', 'Factory', 4760),
  ('2026-09-24', 'Milk', 'HQ', 8400),
  ('2026-09-25', 'Milk', 'Factory', 4340),
  ('2026-09-26', 'Milk', 'Factory', 4935),
  ('2026-09-27', 'Milk', 'Factory', 5495),
  ('2026-09-27', 'Milk', 'HQ', 8400),
  ('2026-09-28', 'Milk', 'Factory', 6195),
  ('2026-09-29', 'Milk', 'Factory', 5145),
  ('2026-09-29', 'Milk', 'HQ', 7200),
  ('2026-10-01', 'Milk', 'Factory', 5845),
  ('2026-10-01', 'Milk', 'Factory', 4865),
  ('2026-10-01', 'Milk', 'HQ', 10050),
  ('2026-10-02', 'Milk', 'Factory', 5635),
  ('2026-10-03', 'Milk', 'Factory', 5180),
  ('2026-10-04', 'Milk', 'HQ', 8650),
  ('2026-10-05', 'Milk', 'Factory', 6965),
  ('2026-10-05', 'Milk', 'HQ', 5450),
  ('2026-10-06', 'Milk', 'Factory', 7490),
  ('2026-10-06', 'Milk', 'HQ', 6500),
  ('2026-10-07', 'Milk', 'Factory', 6370),
  ('2026-10-08', 'Milk', 'Factory', 6230),
  ('2026-10-09', 'Milk', 'Factory', 6195),
  ('2026-10-09', 'Milk', 'HQ', 5900),
  ('2026-10-10', 'Milk', 'Factory', 5670),
  ('2026-10-11', 'Milk', 'Factory', 6580),
  ('2026-10-11', 'Milk', 'HQ', 8400),
  ('2026-10-12', 'Milk', 'Factory', 5740),
  ('2026-10-13', 'Milk', 'Factory', 6265),
  ('2026-10-13', 'Milk', 'HQ', 9500),
  ('2026-10-15', 'Milk', 'Factory', 6335),
  ('2026-10-15', 'Milk', 'Factory', 6440),
  ('2026-10-15', 'Milk', 'HQ', 10650),
  ('2026-10-16', 'Milk', 'Factory', 5950),
  ('2026-10-17', 'Milk', 'Factory', 7525),
  ('2026-10-18', 'Milk', 'Factory', 5320),
  ('2026-10-18', 'Milk', 'HQ', 8850),
  ('2026-10-19', 'Milk', 'Factory', 6790),
  ('2026-10-20', 'Milk', 'Factory', 7735),
  ('2026-10-21', 'Milk', 'Factory', 6230),
  ('2026-10-22', 'Milk', 'Factory', 6720),
  ('2026-10-23', 'Milk', 'Factory', 6720),
  ('2026-10-24', 'Milk', 'Factory', 7525),
  ('2026-10-25', 'Milk', 'Factory', 7525),
  ('2026-10-25', 'Milk', 'HQ', 15950),
  ('2026-10-26', 'Milk', 'Factory', 7105),
  ('2026-10-27', 'Milk', 'Factory', 7385),
  ('2026-10-27', 'Milk', 'HQ', 6500),
  ('2026-10-28', 'Milk', 'Factory', 6755),
  ('2026-10-29', 'Milk', 'Factory', 8155),
  ('2026-10-29', 'Milk', 'HQ', 10450),
  ('2026-10-30', 'Milk', 'Factory', 6440),
  ('2026-10-31', 'Milk', 'Factory', 6545),
  ('2026-11-01', 'Milk', 'Factory', 7350),
  ('2026-11-01', 'Milk', 'HQ', 8200),
  ('2026-11-02', 'Milk', 'Factory', 8225),
  ('2026-11-03', 'Milk', 'Factory', 6790),
  ('2026-11-03', 'Milk', 'HQ', 12800),
  ('2026-11-04', 'Milk', 'Factory', 8015),
  ('2026-11-05', 'Milk', 'Factory', 6475),
  ('2026-11-05', 'Milk', 'HQ', 5700),
  ('2026-11-06', 'Milk', 'Factory', 7770),
  ('2026-11-07', 'Milk', 'Factory', 7140),
  ('2026-11-08', 'Milk', 'Factory', 7035),
  ('2026-11-08', 'Milk', 'HQ', 5350),
  ('2026-11-09', 'Milk', 'Factory', 6825),
  ('2026-11-09', 'Milk', 'HQ', 6000),
  ('2026-11-10', 'Milk', 'HQ', 9850),
  ('2026-11-12', 'Milk', 'HQ', 5200),
  ('2026-11-14', 'Milk', 'Factory', 32670),
  ('2026-11-15', 'Milk', 'Factory', 6365),
  ('2026-11-15', 'Milk', 'HQ', 9450),
  ('2026-11-16', 'Milk', 'Factory', 5755),
  ('2026-11-17', 'Milk', 'Factory', 1260),
  ('2026-11-17', 'Milk', 'HQ', 8500),
  ('2026-11-18', 'Milk', 'Factory', 4920),
  ('2026-11-18', 'Yogurt', 'HQ', 4200),
  ('2026-11-18', 'Matha', 'HQ', 200),
  ('2026-11-19', 'Milk', 'Factory', 6575),
  ('2026-11-19', 'Milk', 'HQ', 12300),
  ('2026-11-19', 'Yogurt', 'HQ', 3900),
  ('2026-11-20', 'Milk', 'Factory', 5590),
  ('2026-11-21', 'Milk', 'Factory', 6365),
  ('2026-11-22', 'Milk', 'Factory', 6700),
  ('2026-11-22', 'Milk', 'HQ', 9250),
  ('2026-11-23', 'Milk', 'Factory', 7035),
  ('2026-11-24', 'Milk', 'Factory', 5590),
  ('2026-11-24', 'Milk', 'HQ', 6700),
  ('2026-11-25', 'Milk', 'Factory', 6365),
  ('2026-11-26', 'Milk', 'Factory', 6700),
  ('2026-11-26', 'Milk', 'HQ', 10300),
  ('2026-11-27', 'Milk', 'Factory', 7035),
  ('2026-11-28', 'Milk', 'Factory', 8710),
  ('2026-11-29', 'Milk', 'Factory', 6700),
  ('2026-11-29', 'Milk', 'HQ', 9000),
  ('2026-11-29', 'Yogurt', 'HQ', 2700);

insert into production_head_expenses (expense_month, category, amount) values
  ('2026-11-01', 'Feed & fodder', 172270),
  ('2026-11-01', 'Medicine & vaccine', 98000),
  ('2026-11-01', 'Labour & salary', 90000),
  ('2026-11-01', 'Silage – processing', 48000),
  ('2026-11-01', 'Packaging', 11594),
  ('2026-11-01', 'Utilities', 11434),
  ('2026-11-01', 'Transport', 6600),
  ('2026-11-01', 'Ingredients (sugar, culture…)', 6225),
  ('2026-11-01', 'Repair & maintenance', 4215),
  ('2026-11-01', 'Office & admin', 2500);
