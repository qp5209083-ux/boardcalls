UPDATE boardcall_users
SET preferences = COALESCE(preferences, '{}'::jsonb) - 'pieceSet'
WHERE COALESCE(preferences, '{}'::jsonb) ? 'pieceSet';
