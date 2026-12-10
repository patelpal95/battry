import { Router, type Request, type Response } from 'express';
import type { ApiResponse, HealthCheckData } from '@batterypro/shared';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';

const healthRouter = Router();

healthRouter.get('/', async (_req: Request, res: Response) => {
  let dbStatus: 'connected' | 'disconnected' = 'disconnected';
  let latencyMs: number | undefined;

  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'connected';
    latencyMs = Date.now() - start;
  } catch {
    dbStatus = 'disconnected';
  }

  const isHealthy = dbStatus === 'connected';
  const payload: ApiResponse<HealthCheckData> = {
    success: isHealthy,
    message: isHealthy
      ? 'BatteryPro ERP API is healthy'
      : 'BatteryPro ERP API is running but database is unreachable',
    data: {
      service: 'batterypro-erp-backend',
      status: isHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.round(process.uptime()),
      environment: env.nodeEnv,
      database: {
        status: dbStatus,
        latencyMs,
      },
    },
  };

  res.status(isHealthy ? 200 : 503).json(payload);
});

export { healthRouter };
