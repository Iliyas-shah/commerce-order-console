import { createApp } from './app.js';
import { openDb } from './db/connection.js';
import { seedIfEmpty } from './db/seed.js';

const db = openDb();
if (seedIfEmpty(db)) console.log('Seeded empty database with the demo catalogue');

const port = Number(process.env.PORT ?? 3000);
const server = createApp(db).listen(port, () => {
  console.log(`Order console running at http://localhost:${port}`);
});

// Close cleanly so the database is checkpointed before the process exits.
function shutdown(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);