-- Default order size: 0.5 L minimum, 10 L per employee.
--
-- Admin -> Settings still held the minimum from 0001_init (1 L), from before orders could be in
-- half litres (0030). The New Batch form now starts from these settings, so they are set to what
-- the factory sells by: 0.5 L to 10 L. Batches already saved keep the sizes they were created with.
update app_settings set min_order = 0.5, employee_cap = 10;

alter table app_settings
  alter column min_order set default 0.5,
  alter column employee_cap set default 10;
