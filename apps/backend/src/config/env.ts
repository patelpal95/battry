import dotenv from 'dotenv';

dotenv.config();

const port = Number(process.env.PORT ?? 4000);

if (Number.isNaN(port) || port <= 0) {
  throw new Error('Invalid PORT environment variable');
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port,
  corsOrigin: process.env.CORS_ORIGIN ?? '*',
  databaseUrl: process.env.DATABASE_URL ?? '',
  jwtSecret: process.env.JWT_SECRET ?? 'batterypro-dev-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
};
