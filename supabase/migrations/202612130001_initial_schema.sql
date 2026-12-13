create extension if not exists pgcrypto;

create type app_role as enum ('owner_admin','outlet_manager','cash_viewer','view_only');

create table outlets (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table outlet_platform_ids (
  outlet_id uuid primary key references outlets(id) on delete cascade,
  orderloop_id text,
  zomato_res_id text,
  swiggy_rid text
);

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role app_role not null default 'view_only',
  created_at timestamptz not null default now()
);

create table user_outlets (
  user_id uuid not null references profiles(id) on delete cascade,
  outlet_id uuid not null references outlets(id) on delete cascade,
  primary key (user_id, outlet_id)
);

create table settings (
  key text primary key,
  value jsonb not null,
  outlet_id uuid references outlets(id) on delete cascade
);

create table import_files (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid references outlets(id),
  import_type text not null,
  file_hash text not null,
  file_name text not null,
  status text not null default 'pending',
  error text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique (outlet_id, import_type, file_hash)
);

create table orderloop_daily_sales (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  sales_date date not null,
  channel text not null,
  sales_ex_gst_paise bigint not null default 0,
  gst_paise bigint not null default 0,
  cash_sales_paise bigint not null default 0,
  source_value_paise bigint,
  unique (outlet_id, sales_date, channel)
);

create table orderloop_orders (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  external_order_id text,
  sales_date date not null,
  datetime timestamptz,
  channel text not null,
  paid_paise bigint not null,
  unique (outlet_id, external_order_id)
);

create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orderloop_orders(id) on delete cascade,
  item_name text not null,
  variant text,
  quantity numeric not null default 1,
  gross_paise bigint not null default 0
);

create table platform_orders (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  platform text not null check (platform in ('zomato','swiggy')),
  external_order_id text,
  sales_date date not null,
  datetime timestamptz,
  paid_paise bigint not null,
  status text not null,
  net_payout_paise bigint,
  import_file_id uuid references import_files(id),
  unique (outlet_id, platform, external_order_id)
);

create table platform_weekly_charges (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  platform text not null,
  period_start date not null,
  period_end date not null,
  charge_type text not null,
  raw_paise bigint not null,
  allocation_rule text not null default 'platform_sales',
  import_file_id uuid references import_files(id)
);

create table order_matches (
  id uuid primary key default gen_random_uuid(),
  platform_order_id uuid not null references platform_orders(id) on delete cascade,
  orderloop_order_id uuid references orderloop_orders(id),
  status text not null check (status in ('matched','review','unmatched')),
  reason text,
  reviewed_by uuid references auth.users(id),
  unique (platform_order_id)
);

create table food_cost_items (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  item_name text not null,
  variant text,
  effective_date date not null,
  cost_paise bigint not null,
  source text not null default 'fixed'
);

create unique index food_cost_items_effective_unique
  on food_cost_items (outlet_id, item_name, coalesce(variant, ''), effective_date);

create table daily_expenses (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  expense_date date not null,
  description text not null,
  amount_paise bigint not null,
  unique (outlet_id, expense_date, description)
);

create table monthly_expenses (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  month date not null,
  category text not null,
  amount_paise bigint not null,
  unique (outlet_id, month, category)
);

create table cash_inward (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  cash_date date not null,
  denoms jsonb not null default '{}'::jsonb,
  total_paise bigint not null default 0,
  unique (outlet_id, cash_date)
);

create table paytm_transactions (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid references outlets(id),
  transaction_date date,
  external_id text,
  amount_paise bigint not null,
  matched_order_id uuid references orderloop_orders(id),
  unique (outlet_id, external_id)
);

create or replace function is_owner_admin()
returns boolean language sql stable security definer as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'owner_admin');
$$;

create or replace function user_has_outlet(p_outlet uuid)
returns boolean language sql stable security definer as $$
  select is_owner_admin() or exists (
    select 1 from user_outlets where user_id = auth.uid() and outlet_id = p_outlet
  );
$$;

alter table outlets enable row level security;
alter table outlet_platform_ids enable row level security;
alter table profiles enable row level security;
alter table user_outlets enable row level security;
alter table settings enable row level security;
alter table import_files enable row level security;
alter table orderloop_daily_sales enable row level security;
alter table orderloop_orders enable row level security;
alter table order_items enable row level security;
alter table platform_orders enable row level security;
alter table platform_weekly_charges enable row level security;
alter table order_matches enable row level security;
alter table food_cost_items enable row level security;
alter table daily_expenses enable row level security;
alter table monthly_expenses enable row level security;
alter table cash_inward enable row level security;
alter table paytm_transactions enable row level security;

create policy outlet_read on outlets for select using (user_has_outlet(id));
create policy outlet_admin on outlets for all using (is_owner_admin()) with check (is_owner_admin());
create policy mapping_read on outlet_platform_ids for select using (user_has_outlet(outlet_id));
create policy mapping_admin on outlet_platform_ids for all using (is_owner_admin()) with check (is_owner_admin());
create policy profile_self on profiles for select using (id = auth.uid() or is_owner_admin());
create policy profile_admin on profiles for all using (is_owner_admin()) with check (is_owner_admin());
create policy user_outlets_access on user_outlets for all using (is_owner_admin() or user_id = auth.uid()) with check (is_owner_admin());
create policy settings_access on settings for all using (outlet_id is null or user_has_outlet(outlet_id));

create policy sales_read on orderloop_daily_sales for select using (user_has_outlet(outlet_id));
create policy sales_write on orderloop_daily_sales for all using (
  user_has_outlet(outlet_id) and exists (select 1 from profiles where id = auth.uid() and role in ('owner_admin','outlet_manager'))
) with check (
  user_has_outlet(outlet_id) and exists (select 1 from profiles where id = auth.uid() and role in ('owner_admin','outlet_manager'))
);
create policy orders_read on orderloop_orders for select using (user_has_outlet(outlet_id));
create policy platform_read on platform_orders for select using (user_has_outlet(outlet_id));
create policy expense_read on daily_expenses for select using (user_has_outlet(outlet_id));
create policy expense_write on daily_expenses for all using (
  exists (select 1 from profiles where id=auth.uid() and role in ('owner_admin','outlet_manager')) and user_has_outlet(outlet_id)
) with check (
  exists (select 1 from profiles where id=auth.uid() and role in ('owner_admin','outlet_manager')) and user_has_outlet(outlet_id)
);
create policy monthly_expense_read on monthly_expenses for select using (user_has_outlet(outlet_id));
create policy monthly_expense_write on monthly_expenses for all using (
  exists (select 1 from profiles where id=auth.uid() and role in ('owner_admin','outlet_manager')) and user_has_outlet(outlet_id)
) with check (
  exists (select 1 from profiles where id=auth.uid() and role in ('owner_admin','outlet_manager')) and user_has_outlet(outlet_id)
);
create policy cash_access on cash_inward for all using (
  user_has_outlet(outlet_id) and exists (select 1 from profiles where id=auth.uid() and role in ('owner_admin','outlet_manager','cash_viewer'))
) with check (
  user_has_outlet(outlet_id) and exists (select 1 from profiles where id=auth.uid() and role in ('owner_admin','outlet_manager','cash_viewer'))
);

create policy generic_write_import on import_files for all using (outlet_id is null or user_has_outlet(outlet_id));
create policy generic_read_orders on order_items for select using (exists (select 1 from orderloop_orders o where o.id=order_id and user_has_outlet(o.outlet_id)));
create policy generic_read_charges on platform_weekly_charges for select using (user_has_outlet(outlet_id));
create policy generic_read_matches on order_matches for select using (exists (select 1 from platform_orders p where p.id=platform_order_id and user_has_outlet(p.outlet_id)));
create policy generic_food_cost on food_cost_items for all using (user_has_outlet(outlet_id));
create policy generic_paytm on paytm_transactions for all using (outlet_id is null or user_has_outlet(outlet_id));

insert into outlets (name) values ('Prahladnagar'), ('Bodakdev');
insert into outlet_platform_ids (outlet_id, orderloop_id, zomato_res_id, swiggy_rid)
select id, 'OL-TEST-' || substr(name,1,3), 'ZM-TEST-' || substr(name,1,3), 'SW-TEST-' || substr(name,1,3)
from outlets;
insert into settings (key, value) values
  ('gst_percent', '5'::jsonb),
  ('royalty_percent', '4'::jsonb),
  ('royalty_base', '"net_sales_ex_gst"'::jsonb);
