/**
 * Smoke test for the Passkey Auth Server.
 *
 * Sets all required env vars BEFORE any imports, then starts
 * the Express app on port 3002 and runs a series of assertions.
 *
 * Run with: npm test
 */

// Must be set before any imports that load config.ts
process.env.RP_ID = 'localhost';
process.env.RP_NAME = 'Passkey Smoke Test';
process.env.RP_ORIGIN = 'http://localhost:3002';
process.env.JWT_SECRET = 'smoke-test-secret-that-is-long-enough-for-zod-32c';
process.env.TURSO_URL = 'file:/tmp/passkey-smoke-test.db';
process.env.APPLE_TEAM_ID = 'TESTTEAMID';
process.env.APPLE_BUNDLE_ID = 'com.example.smoketest';
process.env.PORT = '3002';
process.env.NODE_ENV = 'test';

import * as http from 'http';
import app from '../app';
import { initDb } from '../db';

const BASE_URL = 'http://localhost:3002';
let server: http.Server;

async function post(path: string, body: unknown) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.json();
}

async function get(path: string, token?: string) {
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const response = await fetch(`${BASE_URL}${path}`, { headers });
  return response.json();
}

async function runTests() {
  console.log('🧪 Starting smoke tests...\n');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, message: string) {
    if (condition) {
      console.log(`  ✅ ${message}`);
      passed++;
    } else {
      console.error(`  ❌ FAIL: ${message}`);
      failed++;
    }
  }

  // -----------------------------------------------------------------------
  // 1. Health check
  // -----------------------------------------------------------------------
  console.log('📡 Health Check');
  const health = await get('/health');
  assert(health.status === 'ok', 'Server is healthy');

  // -----------------------------------------------------------------------
  // 2. AASA endpoint
  // -----------------------------------------------------------------------
  console.log('\n🍎 Apple App Site Association');
  const aasa = await get('/.well-known/apple-app-site-association');
  assert(Array.isArray(aasa.webcredentials?.apps), 'AASA has webcredentials.apps array');
  assert(
    aasa.webcredentials?.apps?.[0] === 'TESTTEAMID.com.example.smoketest',
    'AASA app ID is correct'
  );

  // -----------------------------------------------------------------------
  // 3. Registration begin — validate options structure
  // -----------------------------------------------------------------------
  console.log('\n📝 Registration Flow');
  const username = `smoke-${Date.now()}@test.com`;

  const regBegin = await post('/auth/register/begin', {
    username,
    displayName: 'Smoke Test User',
  });
  assert(typeof regBegin.challenge === 'string', 'register/begin returns a challenge');
  assert(regBegin.rp?.id === 'localhost', 'register/begin returns correct RP ID');
  assert(regBegin.rp?.name === 'Passkey Smoke Test', 'register/begin returns correct RP Name');
  assert(
    regBegin.authenticatorSelection?.residentKey === 'required',
    'Resident key is required'
  );
  assert(
    regBegin.authenticatorSelection?.userVerification === 'required',
    'User verification is required'
  );
  assert(
    regBegin.authenticatorSelection?.authenticatorAttachment === 'platform',
    'Platform authenticator (Face ID/Touch ID) is specified'
  );

  // -----------------------------------------------------------------------
  // 4. Calling register/begin again for same user should still work
  //    (returns fresh challenge, excludes existing credentials)
  // -----------------------------------------------------------------------
  const regBegin2 = await post('/auth/register/begin', {
    username,
    displayName: 'Smoke Test User',
  });
  assert(
    typeof regBegin2.challenge === 'string' && regBegin2.challenge !== regBegin.challenge,
    'Subsequent register/begin returns fresh challenge'
  );

  // -----------------------------------------------------------------------
  // 5. Authentication error cases
  // -----------------------------------------------------------------------
  console.log('\n🔐 Authentication Error Cases');
  const loginUnknown = await post('/auth/login/begin', { username: 'nobody@test.com' });
  assert(loginUnknown.error === 'User not found', 'login/begin rejects unknown user');

  const loginNoPasskeys = await post('/auth/login/begin', { username });
  assert(
    loginNoPasskeys.error === 'No passkeys registered for this user',
    'login/begin rejects user with no passkeys'
  );

  // -----------------------------------------------------------------------
  // 6. Input validation
  // -----------------------------------------------------------------------
  console.log('\n🛡️  Input Validation');
  const badReg = await post('/auth/register/begin', { username: '' });
  assert(badReg.error === 'Invalid request', 'Empty username rejected at register/begin');

  const badLogin = await post('/auth/login/begin', {});
  assert(badLogin.error === 'Invalid request', 'Missing username rejected at login/begin');

  const badRegComplete = await post('/auth/register/complete', { username: '' });
  assert(badRegComplete.error === 'Invalid request', 'Empty body rejected at register/complete');

  // -----------------------------------------------------------------------
  // 7. JWT auth middleware
  // -----------------------------------------------------------------------
  console.log('\n🔒 JWT Auth Middleware');
  const meUnauth = await get('/auth/me');
  assert(
    typeof meUnauth.error === 'string' && meUnauth.error.includes('Missing'),
    'GET /auth/me without token → 401 Missing'
  );

  const meBadToken = await get('/auth/me', 'not-a-real-jwt');
  assert(
    typeof meBadToken.error === 'string' && meBadToken.error.includes('Invalid'),
    'GET /auth/me with bad token → 401 Invalid'
  );

  // -----------------------------------------------------------------------
  // 8. Register/complete with no prior challenge
  // -----------------------------------------------------------------------
  console.log('\n🔗 Challenge Flow');
  const noChallenge = await post('/auth/register/complete', {
    username: 'ghost@test.com',
    credential: { id: 'fake', rawId: 'fake', response: {}, type: 'public-key', clientExtensionResults: {} },
  });
  assert(
    noChallenge.error === 'User not found. Call register/begin first.',
    'register/complete → 404 when user does not exist'
  );

  // -----------------------------------------------------------------------
  // Summary
  // -----------------------------------------------------------------------
  console.log(`\n${'─'.repeat(50)}`);
  console.log(`Results: ${passed} passed, ${failed} failed`);

  if (failed > 0) {
    console.error('\n❌ Some tests failed');
    process.exit(1);
  } else {
    console.log('\n✅ All smoke tests passed!');
    console.log('\n💡 To test the full passkey ceremony:');
    console.log('   1. Copy .env.example to .env and fill in your RP_ID, Team ID, etc.');
    console.log('   2. Run: npm run dev');
    console.log('   3. Point your iOS app (iOS 16+ Simulator or device) at the server.');
    console.log('   4. See README.md for the Swift integration guide.\n');
    process.exit(0);
  }
}

// Start a dedicated server instance for testing
server = app.listen(3002, async () => {
  try {
    await initDb(); // bootstrap schema
    await runTests();
  } finally {
    server.close();
    // Cleanup test DB
    try {
      const fs = await import('fs');
      [
        '/tmp/passkey-smoke-test.db',
        '/tmp/passkey-smoke-test.db-wal',
        '/tmp/passkey-smoke-test.db-shm',
      ].forEach((f) => {
        try { fs.unlinkSync(f); } catch { /* ignore */ }
      });
    } catch { /* ignore */ }
  }
});
