-- Preserve journals created through the original private host when users
-- return through Firebase. Verified email is the provider-independent key.
INSERT OR IGNORE INTO profiles(id, email, display_name, created_at, updated_at)
SELECT
  'email:' || lower(email),
  lower(email),
  display_name,
  created_at,
  updated_at
FROM profiles
WHERE id LIKE 'sites:%';

UPDATE quests
SET user_id = (
  SELECT 'email:' || lower(profiles.email)
  FROM profiles
  WHERE profiles.id = quests.user_id
)
WHERE user_id LIKE 'sites:%';

UPDATE experiences
SET user_id = (
  SELECT 'email:' || lower(profiles.email)
  FROM profiles
  WHERE profiles.id = experiences.user_id
)
WHERE user_id LIKE 'sites:%';

UPDATE experience_photos
SET user_id = (
  SELECT 'email:' || lower(profiles.email)
  FROM profiles
  WHERE profiles.id = experience_photos.user_id
)
WHERE user_id LIKE 'sites:%';

DELETE FROM profiles
WHERE id LIKE 'sites:%';
