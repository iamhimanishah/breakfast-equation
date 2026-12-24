-- Invites keep only the invitee's name, and every invite expires 14 days after it was made.
ALTER TABLE invites DROP COLUMN invitee_contact;
ALTER TABLE invites ADD COLUMN expires_at INTEGER;
-- Existing invites keep 14 days from when they were made.
UPDATE invites SET expires_at = created_at + 1209600000 WHERE expires_at IS NULL;
