import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './lib/prisma';

const app = createApp();

const host = '0.0.0.0';
const server = app.listen(env.port, host, () => {
  console.log(`BatteryPro ERP API listening on http://localhost:${env.port} (network: http://${host}:${env.port})`);
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(
      `Port ${env.port} is already in use. Another BatteryPro ERP backend instance may already be running.`
    );
    process.exit(1);
  }
  console.error('Backend server failed to start:', error);
  process.exit(1);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`Received ${signal}. Shutting down BatteryPro ERP API...`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
