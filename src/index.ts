import app from './app';
import { config } from './config';
import { initDb } from './db';

async function start() {
  // Bootstrap database schema before accepting requests
  await initDb();

  const PORT = config.PORT;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🔑 Passkey Auth Server running on http://localhost:${PORT}`);
    console.log(`   RP ID:     ${config.RP_ID}`);
    console.log(`   RP Name:   ${config.RP_NAME}`);
    console.log(`   Origins:   ${config.RP_ORIGIN}`);
    console.log(`   Database:  ${config.TURSO_URL}`);
    console.log(`   Apple App: ${config.APPLE_TEAM_ID}.${config.APPLE_BUNDLE_ID}`);
    console.log(`   Env:       ${config.NODE_ENV}\n`);
  });
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
