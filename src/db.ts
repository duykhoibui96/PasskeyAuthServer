import { createClient } from '@libsql/client';
import { config } from './config';
import type { StoredCredential, User } from './types';

// -------------------------------------------------------------------------
// Turso / libSQL client
//
// Local dev:  TURSO_URL=file:./data/passkey.db  (no auth token needed)
// Production: TURSO_URL=libsql://your-db.turso.io  TURSO_AUTH_TOKEN=...
// -------------------------------------------------------------------------
export const db = createClient({
  url: config.TURSO_URL,
  authToken: config.TURSO_AUTH_TOKEN,
});

// -------------------------------------------------------------------------
// Schema bootstrap — run once at startup
// -------------------------------------------------------------------------
export async function initDb(): Promise<void> {
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS users (
      id          TEXT PRIMARY KEY,
      username    TEXT UNIQUE NOT NULL,
      displayName TEXT NOT NULL,
      createdAt   INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credentials (
      id          TEXT PRIMARY KEY,
      userId      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      publicKey   TEXT NOT NULL,
      counter     INTEGER NOT NULL DEFAULT 0,
      deviceType  TEXT NOT NULL DEFAULT 'singleDevice',
      backedUp    INTEGER NOT NULL DEFAULT 0,
      transports  TEXT NOT NULL DEFAULT '[]',
      createdAt   INTEGER NOT NULL,
      lastUsedAt  INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_credentials_userId ON credentials(userId);
  `);
}

// -------------------------------------------------------------------------
// Row → model helpers
// -------------------------------------------------------------------------
function rowToUser(row: Record<string, unknown>): User {
  return {
    id: row.id as string,
    username: row.username as string,
    displayName: row.displayName as string,
    createdAt: row.createdAt as number,
  };
}

function rowToCredential(row: Record<string, unknown>): StoredCredential {
  return {
    id: row.id as string,
    userId: row.userId as string,
    publicKey: row.publicKey as string,
    counter: row.counter as number,
    deviceType: row.deviceType as string,
    backedUp: Boolean(row.backedUp),
    transports: JSON.parse(row.transports as string),
    createdAt: row.createdAt as number,
    lastUsedAt: (row.lastUsedAt as number | null) ?? null,
  };
}

// -------------------------------------------------------------------------
// User queries
// -------------------------------------------------------------------------
export async function getUserById(id: string): Promise<User | undefined> {
  const result = await db.execute({
    sql: 'SELECT * FROM users WHERE id = ?',
    args: [id],
  });
  const row = result.rows[0];
  return row ? rowToUser(row as unknown as Record<string, unknown>) : undefined;
}

export async function getUserByUsername(username: string): Promise<User | undefined> {
  const result = await db.execute({
    sql: 'SELECT * FROM users WHERE username = ?',
    args: [username],
  });
  const row = result.rows[0];
  return row ? rowToUser(row as unknown as Record<string, unknown>) : undefined;
}

export async function createUser(user: User): Promise<User> {
  await db.execute({
    sql: 'INSERT INTO users (id, username, displayName, createdAt) VALUES (?, ?, ?, ?)',
    args: [user.id, user.username, user.displayName, user.createdAt],
  });
  return user;
}

// -------------------------------------------------------------------------
// Credential (passkey) queries
// -------------------------------------------------------------------------
export async function getCredentialsByUserId(userId: string): Promise<StoredCredential[]> {
  const result = await db.execute({
    sql: 'SELECT * FROM credentials WHERE userId = ?',
    args: [userId],
  });
  return result.rows.map((r) => rowToCredential(r as unknown as Record<string, unknown>));
}

export async function getCredentialById(id: string): Promise<StoredCredential | undefined> {
  const result = await db.execute({
    sql: 'SELECT * FROM credentials WHERE id = ?',
    args: [id],
  });
  const row = result.rows[0];
  return row ? rowToCredential(row as unknown as Record<string, unknown>) : undefined;
}

export async function saveCredential(cred: StoredCredential): Promise<void> {
  await db.execute({
    sql: `INSERT INTO credentials
            (id, userId, publicKey, counter, deviceType, backedUp, transports, createdAt, lastUsedAt)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      cred.id,
      cred.userId,
      cred.publicKey,
      cred.counter,
      cred.deviceType,
      cred.backedUp ? 1 : 0,
      JSON.stringify(cred.transports),
      cred.createdAt,
      cred.lastUsedAt ?? null,
    ],
  });
}

export async function updateCredentialCounter(id: string, newCounter: number): Promise<void> {
  await db.execute({
    sql: 'UPDATE credentials SET counter = ?, lastUsedAt = ? WHERE id = ?',
    args: [newCounter, Date.now(), id],
  });
}
