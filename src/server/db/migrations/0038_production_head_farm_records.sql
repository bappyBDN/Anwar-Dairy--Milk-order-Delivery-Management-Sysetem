-- Production Head: livestock headcounts, land & cultivation and daily milk production, so the
-- farm workbooks (Livestock Population, Land & Cultivation, Milk Production) have a proper home.
--
-- Same rules as 0037: names live in lookup tables matched by ph_name_key, records point at them
-- by id, and every record has a natural key so uploading a file again updates it in place
-- instead of adding a copy.

-- 1. Herd groups (Milking cows, Calves, ...) and dated headcounts.
create table production_head_herd_groups (
  id         int generated always as identity primary key,
  name       text not null check (length(btrim(name)) between 1 and 60),
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
create unique index production_head_herd_groups_name_key
  on production_head_herd_groups (ph_name_key(name));
insert into production_head_herd_groups (name, sort_order) values
  ('Milking cows', 1), ('Calves', 2), ('Pregnant cows', 3), ('Beef cattle', 4),
  ('Dry / unproductive', 5);

create table production_head_herd_counts (
  id         bigint generated always as identity primary key,
  counted_on date not null,
  group_id   int not null references production_head_herd_groups (id),
  head_count int not null check (head_count >= 0),
  import_id  bigint references production_head_imports (id) on delete set null,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint production_head_herd_counts_day_group_key unique (counted_on, group_id)
);
create index production_head_herd_counts_group_idx on production_head_herd_counts (group_id);
create index production_head_herd_counts_import_idx on production_head_herd_counts (import_id);

-- 2. Crops, land plots, what each plot grows and what is planned on it.
create table production_head_crops (
  id         int generated always as identity primary key,
  name       text not null check (length(btrim(name)) between 1 and 60),
  sort_order int not null default 100,
  created_at timestamptz not null default now()
);
create unique index production_head_crops_name_key on production_head_crops (ph_name_key(name));
insert into production_head_crops (name, sort_order) values ('Maize', 1);

create table production_head_land_plots (
  id               bigint generated always as identity primary key,
  mouja            text not null check (length(btrim(mouja)) between 1 and 120),
  district         text not null default '' check (length(district) <= 120),
  available_bigha  numeric(12,2) not null check (available_bigha >= 0),
  cultivable_bigha numeric(12,2) check (cultivable_bigha >= 0),
  cultivated_bigha numeric(12,2) check (cultivated_bigha >= 0),
  import_id        bigint references production_head_imports (id) on delete set null,
  created_by       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
-- One plot per mouja and area: "Sinabah, Kaliakoir" uploaded again is the same plot.
create unique index production_head_land_plots_place_key
  on production_head_land_plots (ph_name_key(mouja), ph_name_key(district));
create index production_head_land_plots_import_idx on production_head_land_plots (import_id);

create table production_head_land_plot_crops (
  plot_id bigint not null references production_head_land_plots (id) on delete cascade,
  crop_id int not null references production_head_crops (id),
  primary key (plot_id, crop_id)
);
create index production_head_land_plot_crops_crop_idx on production_head_land_plot_crops (crop_id);

create table production_head_land_crop_plans (
  plot_id       bigint not null references production_head_land_plots (id) on delete cascade,
  crop_id       int not null references production_head_crops (id),
  planned_bigha numeric(12,2) not null check (planned_bigha >= 0),
  primary key (plot_id, crop_id)
);
create index production_head_land_crop_plans_crop_idx on production_head_land_crop_plans (crop_id);

-- 3. Daily milk production, one row per day.
create table production_head_milk_production (
  id           bigint generated always as identity primary key,
  produced_on  date not null unique,
  milking_cows int check (milking_cows >= 0),
  morning_l    numeric(12,2) check (morning_l >= 0),
  afternoon_l  numeric(12,2) check (afternoon_l >= 0),
  night_l      numeric(12,2) check (night_l >= 0),
  total_l      numeric(12,2) not null check (total_l >= 0),
  calf_l       numeric(12,2) check (calf_l >= 0),
  to_hq_l      numeric(12,2) check (to_hq_l >= 0),
  import_id    bigint references production_head_imports (id) on delete set null,
  created_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index production_head_milk_production_import_idx
  on production_head_milk_production (import_id);

-- 4. The upload history counts the new records too, and lines a corrected ledger replaced.
alter table production_head_imports
  add column collections_removed int not null default 0,
  add column records_added       int not null default 0,
  add column records_updated     int not null default 0,
  add column records_unchanged   int not null default 0;
