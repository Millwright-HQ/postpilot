import crypto from 'node:crypto';

// Ties a reset link to the current password hash, so it works once and dies if the password changes.
export const fingerprint = (hash) => crypto.createHash('sha256').update(String(hash)).digest('base64url').slice(0, 16);
