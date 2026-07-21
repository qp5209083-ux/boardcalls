UPDATE boardcall_users
SET preferences = COALESCE(preferences, '{}'::jsonb) || '{"boardTheme":"boardcall-green"}'::jsonb
WHERE NOT (COALESCE(preferences, '{}'::jsonb) ? 'boardTheme');
