UPDATE boardcall_users
SET preferences = jsonb_set(
  COALESCE(preferences, '{}'::jsonb),
  '{boardTheme}',
  '"boardcall-red"'::jsonb,
  true
)
WHERE COALESCE(preferences->>'boardTheme', 'boardcall-green') = 'boardcall-green';

UPDATE boardcall_users
SET preferences = jsonb_set(
  COALESCE(preferences, '{}'::jsonb),
  '{pieceSet}',
  '"staunton"'::jsonb,
  true
)
WHERE NOT (COALESCE(preferences, '{}'::jsonb) ? 'pieceSet');
