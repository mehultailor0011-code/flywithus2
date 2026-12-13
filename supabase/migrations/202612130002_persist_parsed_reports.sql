alter table import_files
  add column if not exists parsed_data jsonb;

grant select, insert, update, delete
  on table outlets, import_files, cash_inward, food_cost_items
  to authenticated;

drop policy if exists generic_write_import on import_files;
drop policy if exists import_files_read on import_files;
drop policy if exists import_files_insert on import_files;
drop policy if exists import_files_update on import_files;
drop policy if exists import_files_delete on import_files;

create policy import_files_read on import_files
  for select using (outlet_id is not null and user_has_outlet(outlet_id));

create policy import_files_insert on import_files
  for insert with check (
    outlet_id is not null
    and user_has_outlet(outlet_id)
    and exists (
      select 1 from profiles
      where id = auth.uid() and role in ('owner_admin', 'outlet_manager')
    )
  );

create policy import_files_update on import_files
  for update using (
    outlet_id is not null
    and user_has_outlet(outlet_id)
    and exists (
      select 1 from profiles
      where id = auth.uid() and role in ('owner_admin', 'outlet_manager')
    )
  ) with check (
    outlet_id is not null
    and user_has_outlet(outlet_id)
    and exists (
      select 1 from profiles
      where id = auth.uid() and role in ('owner_admin', 'outlet_manager')
    )
  );

create policy import_files_delete on import_files
  for delete using (
    outlet_id is not null
    and user_has_outlet(outlet_id)
    and exists (
      select 1 from profiles
      where id = auth.uid() and role in ('owner_admin', 'outlet_manager')
    )
  );

drop policy if exists generic_food_cost on food_cost_items;
create policy food_cost_read on food_cost_items
  for select using (user_has_outlet(outlet_id));

create policy food_cost_insert on food_cost_items
  for insert with check (
    user_has_outlet(outlet_id)
    and exists (
      select 1 from profiles
      where id = auth.uid() and role in ('owner_admin', 'outlet_manager')
    )
  );

create policy food_cost_update on food_cost_items
  for update using (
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

create policy food_cost_delete on food_cost_items
  for delete using (
    user_has_outlet(outlet_id)
    and exists (
      select 1 from profiles
      where id = auth.uid() and role in ('owner_admin', 'outlet_manager')
    )
  );
