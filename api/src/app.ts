import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { pool } from './db.js';
import { errorHandler } from './lib/errors.js';
import { authRouter } from './modules/auth/routes.js';
import { usersRouter } from './modules/users/routes.js';
import { locationsRouter } from './modules/locations/routes.js';
import { toolsRouter } from './modules/screening-tools/routes.js';
import { devicesRouter } from './modules/devices/routes.js';
import { consentRouter } from './modules/consent/routes.js';
import { syncRouter } from './modules/sync/routes.js';
import { config } from './config.js';
import { reportsRouter } from './modules/reports/routes.js';
import { referralsRouter } from './modules/referrals/routes.js';
import { publicRouter } from './modules/public/routes.js';
import { dataRequestsRouter } from './modules/data-requests/routes.js';
import { councilRouter } from './modules/council/routes.js';
import { accessRouter } from './modules/access/routes.js';
import { accessDeliveryRouter } from './modules/access/delivery.js';
import { publicDeliveryRouter } from './modules/public/delivery.js';
import { publicStatisticsRouter } from './modules/public/statistics.js';
import { syncFollowUpsRouter } from './modules/sync/followUps.js';
import { followUpsRouter } from './modules/follow-ups/routes.js';
import { benefitsRouter } from './modules/benefits/routes.js';
import { publicBenefitsRouter } from './modules/public/benefits.js';
import { publicMyDataRouter } from './modules/public/myData.js';
import { syncChoicesRouter } from './modules/sync/choices.js';
import { kadchmaRouter } from './modules/kadchma/routes.js';
import { publicDemoRouter } from './modules/demo/routes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const api = express.Router();

  api.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  api.get('/health/db', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ database: 'ok' });
  });

  api.use('/auth', authRouter);
  api.use('/users', usersRouter);
  api.use('/locations', locationsRouter);
  api.use('/screening-tools', toolsRouter);
  api.use('/devices', devicesRouter);
  api.use('/consent', consentRouter);
  api.use('/sync', syncRouter);
  api.use('/sync', syncFollowUpsRouter);
  api.use('/follow-ups', followUpsRouter);
  api.use('/benefits', benefitsRouter);
  api.use('/public', publicBenefitsRouter);
  api.use('/reports', reportsRouter);
  api.use('/referrals', referralsRouter);
  api.use('/public', publicRouter);
  api.use('/requests', dataRequestsRouter);
  api.use('/council', councilRouter);
  api.use('/access', accessRouter);
  api.use('/access', accessDeliveryRouter);
  api.use('/public', publicDeliveryRouter);
  api.use('/public', publicStatisticsRouter);
  api.use('/public', publicMyDataRouter);
  api.use('/sync', syncChoicesRouter);
  api.use('/kadchma', kadchmaRouter);
  api.use('/public', publicDemoRouter);

  app.use('/api', api);

  app.use((_req, res) => {
    res.status(404).json({ error: 'not_found' });
  });

  app.use(errorHandler);

  return app;
}