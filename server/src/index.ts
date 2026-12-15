import { createHarnessServer } from './bootstrap.js';

async function main(): Promise<void> {
  const server = await createHarnessServer();
  const address = await server.start();
  console.log(`Signature Harness 0.1.0 listening at ${address}`);

  const shutdown = async () => {
    await server.stop();
    process.exit(0);
  };

  process.once('SIGINT', () => void shutdown());
  process.once('SIGTERM', () => void shutdown());
}

void main();
