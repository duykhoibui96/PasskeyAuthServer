import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

// -------------------------------------------------------------------------
// Schema validation via Zod — fail fast at startup if misconfigured
// -------------------------------------------------------------------------
const configSchema = z.object({
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // WebAuthn
  RP_ID: z.string().min(1, 'RP_ID is required (e.g. localhost or example.com)'),
  RP_NAME: z.string().min(1, 'RP_NAME is required').default('Passkey App'),
  RP_ORIGIN: z.string().min(1, 'RP_ORIGIN is required (e.g. https://example.com)'),

  // Apple App Site Association
  APPLE_TEAM_ID: z.string().default('XXXXXXXXXX'),
  APPLE_BUNDLE_ID: z.string().default('com.example.app'),

  // Security
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  CHALLENGE_TTL_SECONDS: z.coerce.number().default(60),

  // Turso (libSQL) Database
  // Use a local file URL for development: file:./data/passkey.db
  // Use your Turso remote URL for production: libsql://your-db.turso.io
  TURSO_URL: z.string().default('file:./data/passkey.db'),
  TURSO_AUTH_TOKEN: z.string().optional(), // not needed for local file DBs
});

function loadConfig() {
  const result = configSchema.safeParse(process.env);
  if (!result.success) {
    console.error('❌ Invalid configuration:');
    result.error.issues.forEach((issue) => {
      console.error(`  ${issue.path.join('.')}: ${issue.message}`);
    });
    process.exit(1);
  }
  return result.data;
}

export const config = loadConfig();

// Derived helpers
export const rpOrigins = config.RP_ORIGIN.split(',').map((o) => o.trim());
