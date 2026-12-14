import cors from 'cors';
import express, { type Application } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { authRouter } from './routes/auth.routes';
import { catalogRouter } from './routes/catalog.routes';
import { dashboardRouter } from './routes/dashboard.routes';
import { healthRouter } from './routes/health.routes';
import { operationsRouter } from './routes/operations.routes';
import { publicRouter } from './routes/public.routes';
import { warrantyRouter } from './routes/warranty.routes';

export function createApp(): Application {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
    }),
  );
  app.use(cors({ origin: env.corsOrigin }));
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(morgan('dev'));

  app.get('/', (_req, res) => {
    res.json({
      success: true,
      message: 'Welcome to BatteryPro ERP REST API',
      healthEndpoint: '/api/health',
      publicWarrantyPage: '/warranty',
    });
  });

  app.use('/api/health', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/dashboard', dashboardRouter);
  app.use('/api', catalogRouter);
  app.use('/api', operationsRouter);
  app.use('/api', warrantyRouter);
  app.use('/', publicRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
