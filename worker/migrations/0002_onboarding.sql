-- NULL means not onboarded. Existing rows stay NULL, so those users go through onboarding once.
ALTER TABLE users ADD COLUMN onboarded_at INTEGER;
