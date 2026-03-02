import { config } from './config';

// -------------------------------------------------------------------------
// In-memory challenge store with TTL
//
// For production with multiple server instances, swap this for a Redis-backed
// store. The interface is intentionally simple to make that easy.
//
// Challenges are keyed by a token that ties the begin → complete flow:
//   - Registration:   keyed by username
//   - Authentication: keyed by username
// -------------------------------------------------------------------------

interface ChallengeEntry {
  challenge: string;
  expiresAt: number; // Unix ms
}

const store = new Map<string, ChallengeEntry>();

// Periodically clean up expired entries (every 30 seconds)
const CLEANUP_INTERVAL_MS = 30_000;
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (entry.expiresAt <= now) {
      store.delete(key);
    }
  }
}, CLEANUP_INTERVAL_MS).unref(); // .unref() so this doesn't keep the process alive

// -------------------------------------------------------------------------
// Public API
// -------------------------------------------------------------------------

/**
 * Store a challenge for a given key (e.g. username).
 * Overwrites any existing challenge for this key.
 */
export function setChallenge(key: string, challenge: string): void {
  store.set(key, {
    challenge,
    expiresAt: Date.now() + config.CHALLENGE_TTL_SECONDS * 1000,
  });
}

/**
 * Retrieve and immediately delete the challenge for a key.
 * Returns undefined if not found or expired (one-time use).
 */
export function consumeChallenge(key: string): string | undefined {
  const entry = store.get(key);
  if (!entry) return undefined;

  store.delete(key); // consume regardless of expiry
  if (entry.expiresAt <= Date.now()) return undefined; // expired

  return entry.challenge;
}

/**
 * Peek at a challenge without consuming it (use sparingly).
 */
export function peekChallenge(key: string): string | undefined {
  const entry = store.get(key);
  if (!entry || entry.expiresAt <= Date.now()) return undefined;
  return entry.challenge;
}
