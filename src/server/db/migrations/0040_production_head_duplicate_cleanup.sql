-- Production Head: clear the duplicates left by the first Bulk upload of the farm workbooks, and
-- record expense totals that a replacing upload removes.
--
-- 0035 seeded an early copy of the collection ledger and of the November 2026 expense list. The
-- corrected workbooks (Anwar_Organic_Revenue_Sep_Nov_2026.xlsx, Anwar_Organic_Expenditure.xlsx)
-- were later uploaded with "full record" off, so the old seeded lines stayed next to the new ones
-- and were counted twice. This makes every database hold exactly what the workbooks say. Only
-- seeded rows (no import, no author) are removed; anything a person typed in or uploaded stays.
-- Each removal is written to the audit trail.

-- 1. Upload history counts expense totals a replacing upload removes.
alter table production_head_imports
  add column expenses_removed int not null default 0;

-- 2. Collections: Milk – Factory, 21–29 Nov 2026. The seeded figures were superseded by the
--    corrected ledger (which has no Factory sale on 27 or 28 Nov at all). Overstated ৳61,200.
with removed as (
  delete from production_head_collections c
  using production_head_products p, production_head_channels ch,
        (values ('2026-11-21'::date, 6365::numeric), ('2026-11-22', 6700), ('2026-11-23', 7035),
                ('2026-11-24', 5590), ('2026-11-25', 6365), ('2026-11-26', 6700),
                ('2026-11-27', 7035), ('2026-11-28', 8710), ('2026-11-29', 6700)) as old(d, a)
  where p.id = c.product_id and ph_name_key(p.name) = 'milk'
    and ch.id = c.channel_id and ph_name_key(ch.name) = 'factory'
    and c.collected_on = old.d and c.amount = old.a
    and c.import_id is null and c.created_by is null
  returning c.id, c.collected_on, c.amount
)
insert into production_head_audit (user_id, user_name, action, record_kind, record_id, label)
select null, 'System (duplicate clean-up)', 'Deleted', 'collection', id,
       to_char(collected_on, 'YYYY-MM-DD') || ' · Milk · Factory · ৳' || to_char(amount, 'FM999,999,990')
       || ' (superseded by the corrected Sep–Nov 2026 ledger)'
from removed;

--    The corrected lines, for a database that never had the workbook uploaded. Already there
--    (as on production) means nothing is added.
insert into production_head_collections (collected_on, product_id, channel_id, amount, occurrence)
select v.d, p.id, ch.id, v.a, 1
from (values ('2026-11-21'::date, 'milk', 'factory', 5965::numeric),
             ('2026-11-22', 'milk', 'factory', 6470), ('2026-11-23', 'milk', 'factory', 5400),
             ('2026-11-24', 'milk', 'factory', 6645), ('2026-11-25', 'milk', 'factory', 7205),
             ('2026-11-26', 'milk', 'factory', 7395), ('2026-11-29', 'milk', 'factory', 5645),
             ('2026-11-30', 'milk', 'factory', 5310), ('2026-11-30', 'milk', 'hq', 8400))
     as v(d, product, channel, a)
join production_head_products p on ph_name_key(p.name) = v.product
join production_head_channels ch on ph_name_key(ch.name) = v.channel
where not exists (
  select 1 from production_head_collections c
  where c.collected_on = v.d and c.product_id = p.id and c.channel_id = ch.id and c.amount = v.a);

-- 3. Expenses, November 2026: the Expenditure workbook is the full list for the month. The
--    seeded lines it does not contain are removed, and its figures are made sure of.
insert into production_head_expense_categories (name) values
  ('Dairy cow purchase'), ('Beef fattening cattle purchase'),
  ('Cattle feed purchases (Concentrate Feed & Straw)'), ('Medicine & vaccine'),
  ('Maize, green grass, and vegetable cultivation expenses'), ('Sugarcane cultivation expenses'),
  ('Machinery repair'), ('Chopping machine purchase'), ('Monthly Staff Salary & Day Labor Payment')
on conflict do nothing;

create temporary table nov_2026_expenditure (key text primary key, amount numeric(14,2));
insert into nov_2026_expenditure (key, amount)
select ph_name_key(n), a
from (values ('Dairy cow purchase', 3087000), ('Beef fattening cattle purchase', 2189000),
             ('Cattle feed purchases (Concentrate Feed & Straw)', 893000),
             ('Medicine & vaccine', 51886),
             ('Maize, green grass, and vegetable cultivation expenses', 128370),
             ('Sugarcane cultivation expenses', 108000), ('Machinery repair', 21100),
             ('Chopping machine purchase', 180000),
             ('Monthly Staff Salary & Day Labor Payment', 142000)) as v(n, a);

with removed as (
  delete from production_head_expenses e
  using production_head_expense_categories k
  where k.id = e.category_id and e.expense_month = '2026-11-01'
    and e.import_id is null and e.created_by is null
    and not exists (select 1 from nov_2026_expenditure x where x.key = ph_name_key(k.name))
  returning e.id, k.name, e.amount
)
insert into production_head_audit (user_id, user_name, action, record_kind, record_id, label)
select null, 'System (duplicate clean-up)', 'Deleted', 'expenseTotal', id,
       'Nov 2026 · ' || name || ' · ৳' || to_char(amount, 'FM999,999,990')
       || ' (replaced by the Expenditure workbook)'
from removed;

insert into production_head_expenses (expense_month, category_id, amount)
select '2026-11-01', k.id, x.amount
from nov_2026_expenditure x
join production_head_expense_categories k on ph_name_key(k.name) = x.key
on conflict on constraint production_head_expenses_month_category_key do update
  set amount = excluded.amount, updated_at = now()
  where production_head_expenses.amount is distinct from excluded.amount;
drop table nov_2026_expenditure;

-- 4. Buying animals or a machine is capital, not a running cost. 0039 meant to mark these, but the
--    categories only arrived with the upload, after 0039 had run.
update production_head_expense_categories set is_capital = true
where ph_name_key(name) in ('livestock purchase', 'dairy cow purchase',
                            'beef fattening cattle purchase', 'chopping machine purchase')
  and not is_capital;
