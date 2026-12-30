-- Users who opted into "error" were receiving energy outage alerts under it; keep them receiving those under energy_down.
UPDATE `config`
SET `value` = `value` || ',energy_down'
WHERE `key` = 'notification_enabled_events'
  AND (',' || REPLACE(`value`, ' ', '') || ',') LIKE '%,error,%'
  AND (',' || REPLACE(`value`, ' ', '') || ',') NOT LIKE '%,energy_down,%';
