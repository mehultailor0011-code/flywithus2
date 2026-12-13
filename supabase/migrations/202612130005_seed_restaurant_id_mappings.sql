insert into outlets (name, is_active) values
  ('Prahladnagar', true),
  ('Surdhara', true),
  ('Vastrapur', true),
  ('Bodakdev', true),
  ('Shyamal', true),
  ('Maninagar', true),
  ('Ghodasar', true),
  ('Bapunagar', true),
  ('Nikol', true),
  ('Paldi', true)
on conflict (name) do update set is_active = excluded.is_active;

grant select on table outlet_platform_ids to authenticated;

with platform_ids(outlet_name, orderloop_id, zomato_res_id, swiggy_rid) as (
  values
    ('Prahladnagar', '277', '19711677', '381585'),
    ('Surdhara', '306', '19711794', '378915'),
    ('Vastrapur', '307', '19711734', '381498'),
    ('Bodakdev', '964', '19708611', '381492'),
    ('Shyamal', '372', '19791632', '404306'),
    ('Maninagar', '857', '19711909', '327839'),
    ('Ghodasar', '967', '19901958', '418529'),
    ('Bapunagar', '187', '19901310', '419725'),
    ('Nikol', '764', '19874449', '419751'),
    ('Paldi', null, null, null)
)
insert into outlet_platform_ids (outlet_id, orderloop_id, zomato_res_id, swiggy_rid)
select outlets.id, platform_ids.orderloop_id, platform_ids.zomato_res_id, platform_ids.swiggy_rid
from platform_ids
join outlets on outlets.name = platform_ids.outlet_name
on conflict (outlet_id) do update set
  orderloop_id = excluded.orderloop_id,
  zomato_res_id = excluded.zomato_res_id,
  swiggy_rid = excluded.swiggy_rid;
