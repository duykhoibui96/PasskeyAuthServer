import type { AuthenticatorTransportFuture } from '@simplewebauthn/server/script/deps';

// -------------------------------------------------------------------------
// User model (stored in DB)
// -------------------------------------------------------------------------
export interface User {
  id: string;          // UUID
  username: string;    // e.g. email address or chosen username
  displayName: string;
  createdAt: number;   // Unix timestamp (ms)
}

// -------------------------------------------------------------------------
// Stored passkey credential (per-device, per-user)
// -------------------------------------------------------------------------
export interface StoredCredential {
  id: string;                              // Base64url-encoded credential ID
  userId: string;                          // FK → User.id
  publicKey: string;                       // Base64url-encoded COSE public key
  counter: number;                         // Signature counter (replay protection)
  deviceType: string;                      // 'singleDevice' | 'multiDevice'
  backedUp: boolean;                       // Whether the credential is synced/backed up
  transports: AuthenticatorTransportFuture[]; // e.g. ['internal']
  createdAt: number;
  lastUsedAt: number | null;
}

// -------------------------------------------------------------------------
// JWT payload (what we embed in the token)
// -------------------------------------------------------------------------
export interface JWTPayload {
  sub: string;         // User ID
  username: string;
  iat?: number;
  exp?: number;
}

// -------------------------------------------------------------------------
// Express req augmentation
// -------------------------------------------------------------------------
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

// -------------------------------------------------------------------------
// Request body shapes (validated by Zod in routes)
// -------------------------------------------------------------------------
export interface RegisterBeginBody {
  username: string;
  displayName: string;
}

export interface RegisterCompleteBody {
  username: string;
  credential: Record<string, unknown>; // PublicKeyCredential JSON
}

export interface LoginBeginBody {
  username: string;
}

export interface LoginCompleteBody {
  username: string;
  credential: Record<string, unknown>; // PublicKeyCredential JSON
}
