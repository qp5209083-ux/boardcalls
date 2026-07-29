UPDATE boardcall_users
SET preferences = jsonb_set(
  COALESCE(preferences, '{}'::jsonb),
  '{pieceSet}',
  to_jsonb(
    CASE COALESCE(preferences->>'pieceSet', 'classic-realistic')
      WHEN 'classic' THEN 'classic-realistic'
      WHEN 'modern' THEN 'minimal'
      WHEN 'staunton' THEN 'classic-realistic'
      WHEN 'neo' THEN 'futuristic'
      WHEN 'minimal' THEN 'minimal'
      WHEN 'tournament' THEN 'tournament'
      WHEN 'luxury' THEN 'luxury'
      WHEN 'futuristic' THEN 'futuristic'
      ELSE 'classic-realistic'
    END
  ),
  true
);
