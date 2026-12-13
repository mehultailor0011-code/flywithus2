create table match_review_decisions (
  id uuid primary key default gen_random_uuid(),
  outlet_id uuid not null references outlets(id) on delete cascade,
  platform_order_key text not null,
  orderloop_order_key text,
  status text not null check (status in ('matched', 'unmatched')),
  reviewed_by uuid references auth.users(id),
  updated_at timestamptz not null default now(),
  unique (outlet_id, platform_order_key),
  check (
    (status = 'matched' and orderloop_order_key is not null)
    or (status = 'unmatched' and orderloop_order_key is null)
  )
);

alter table match_review_decisions enable row level security;
grant select, insert, update, delete on table match_review_decisions to authenticated;

create policy match_review_decisions_read on match_review_decisions
  for select using (user_has_outlet(outlet_id));

create policy match_review_decisions_write on match_review_decisions
  for all using (
    user_has_outlet(outlet_id)
    and exists (
      select 1 from profiles
      where id = auth.uid() and role in ('owner_admin', 'outlet_manager')
    )
  ) with check (
    user_has_outlet(outlet_id)
    and exists (
      select 1 from profiles
      where id = auth.uid() and role in ('owner_admin', 'outlet_manager')
    )
  );
