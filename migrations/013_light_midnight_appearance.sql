UPDATE boardcall_users
SET preferences = jsonb_set(
  COALESCE(preferences, '{}'::jsonb),
  '{theme}',
  '"midnight"'::jsonb,
  true
)
WHERE COALESCE(preferences->>'theme', '') NOT IN ('light', 'midnight');
