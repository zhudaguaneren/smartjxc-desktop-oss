import { createElectronParentChannel } from './services/electronParentChannel';
import { getBoundStandaloneSqliteSequelize } from './config/standaloneSqliteSequelize';

if (!getBoundStandaloneSqliteSequelize()) {
  throw new Error('单机 API 必须由 SQLite 启动入口绑定文件库');
}
const shutdownState: { application?: (reason: string, exitCode: number) => void } = {};

process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught Exception:', err);
  console.error(err.stack);
  if (shutdownState.application) shutdownState.application('uncaughtException', 1);
  else process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[FATAL] Unhandled Rejection at:', promise, 'reason:', reason);
  if (shutdownState.application) shutdownState.application('unhandledRejection', 1);
  else process.exit(1);
});

import path from 'path';
import express, { type Request } from 'express';
import type { QueryOptions } from 'sequelize';
import { testConnection } from './config/database';
import { standaloneSqliteBusinessManifest } from './config/standaloneSqliteBusinessCatalog';
import { readStandaloneSqliteMigrationNames } from './config/standaloneSqliteMigrations';
import { isStandaloneSqliteRestoreTrial } from './config/standaloneSqlitePhysicalRestore';
import authRoutes from './routes/auth';
import { createStandaloneAuthRecoveryRouter } from './routes/standaloneAuthRecovery';
import { createStandaloneFactoryResetRouter } from './routes/standaloneFactoryReset';
import {
  createStandaloneExclusiveRestoreRouter,
  createStandaloneRestoreSharedRouter,
} from './routes/standaloneRestoreRecovery';
import categoryRoutes from './routes/categories';
import productRoutes from './routes/products';
import supplierRoutes from './routes/suppliers';
import customerRoutes from './routes/customers';
import purchaseRoutes from './routes/purchases';
import salesRoutes from './routes/sales';
import stockRoutes from './routes/stocks';
import stocktakeRoutes from './routes/stocktakes';
import financeRoutes from './routes/finances';
import dashboardRoutes from './routes/dashboard';
import { createDatabaseRouter } from './routes/databaseRouter';
import settingsRoutes from './routes/settings';
import logRoutes from './routes/logRoutes';
import pendingRoutes from './routes/pending';
import quoteRoutes from './routes/quotes';
import deliveryRoutes from './routes/deliveries';
import customerPriceRoutes from './routes/customerPrices';
import apiAccessRoutes from './routes/apiAccess';
import openApiRoutes from './routes/openApi';
import { mountRetiredSystemUpdateRoutes } from './routes/systemUpdate';
import userPreferencesRoutes from './routes/userPreferences';
import { apiLimiter, loginLimiter } from './middleware/rateLimiter';
import apiNotFound from './middleware/apiNotFound';
import { logger } from './utils/logger';
import { localRequestBoundary } from './middleware/localRequestBoundary';
import { createSharedMaintenanceAdmission } from './middleware/sharedMaintenanceAdmission';
import { configureSecurityHeaders } from './middleware/securityHeaders';
import sequelize from './config/database';
import { checkReadiness } from './services/readinessService';
import { createStandaloneHttpRuntime } from './services/standaloneHttpRuntime';
import { HttpRequestWorkLedger } from './services/httpRequestWorkLedger';
import { HttpRequestWorkDomains } from './services/httpRequestWorkDomains';
import { installExpress4RequestWorkAdapter } from './services/express4RequestWorkAdapter';
import { sendOwnedFile } from './services/ownedFileSender';
import { createOwnedStaticFiles } from './services/ownedStaticFiles';
import type { SendStreamWorkOwner } from './services/sendStreamWorkOwner';
import type { BodyParserWorkOwner } from './middleware/bodyParserWorkOwner';
import { SchedulerService } from './services/scheduler';
import { StandaloneMaintenanceCoordinator } from './services/standaloneMaintenanceCoordinator';
import { StandaloneMaintenanceGate } from './services/standaloneMaintenanceGate';
import { parseServerPort } from './utils/serverListenConfig';
import {
  createStartupInstanceRuntime,
  type StartupInstanceRuntime,
} from './services/startupInstanceRuntime';

const app = express();
const restoreTrial = isStandaloneSqliteRestoreTrial();
const port = parseServerPort(process.env.PORT);
const host = '127.0.0.1';
// 已准入请求的实际工作归入各自账本，并同步汇总到原停机账本。
const httpWorkLedger = new HttpRequestWorkLedger();
const httpWorkDomains = new HttpRequestWorkDomains(httpWorkLedger);
const maintenance = new StandaloneMaintenanceCoordinator(
  new StandaloneMaintenanceGate(),
  SchedulerService,
);
const parserWorkOwner: BodyParserWorkOwner = (req, kind) =>
  httpWorkDomains.requireLedger(req).begin(kind === 'callback' ? 'callback' : 'stream');
const fileWorkOwnerFor = (req: Request): SendStreamWorkOwner => {
  const ledger = httpWorkDomains.requireLedger(req);
  return (kind) => ledger.begin(kind === 'operation' ? 'callback' : 'stream');
};
const { server, lifecycle, apiJsonParser, urlencodedParser } = createStandaloneHttpRuntime(app, {
  timeoutMs: 25000,
  stopScheduledWork: () => SchedulerService.shutdown(),
  closeDatabase: () => sequelize.close(),
  report: (event, detail) => logger.info(event, detail),
  parserWorkOwner,
  waitForParserWork: () => httpWorkLedger.whenIdle(),
  waitForAbortedRequestWork: (req) => httpWorkDomains.requireLedger(req).whenIdle(),
});
let exitScheduled = false;
// 构造期间父通道可能已经断开，停机闭包须先看到明确的空状态。
let startupInstance: StartupInstanceRuntime | undefined = undefined;
/** 可信恢复worker在实际就绪后收口试启动；保留原排空、调度和关库门槛。 */
export async function stopStandaloneSqliteRestoreTrial(): Promise<void> {
  if (!restoreTrial || exitScheduled || lifecycle.state !== 'running') {
    throw new Error('仅运行中的恢复试启动可以取得停机证明');
  }
  maintenance.close();
  startupInstance?.close();
  const code = await lifecycle.shutdown('restore_trial_verified', 0);
  if (code !== 0 || !['stopped'].includes(lifecycle.state)) {
    throw new Error('恢复试启动排空或关库未确认');
  }
}
shutdownState.application = (reason, exitCode) => {
  maintenance.close();
  startupInstance?.close();
  const finished = lifecycle.shutdown(reason, exitCode);
  if (exitScheduled) return;
  exitScheduled = true;
  void finished
    .then((code) => process.exit(code))
    .catch((error) => {
      logger.error('shutdown_failed', { error });
      process.exit(1);
    });
};
const utilityPort = (
  process as typeof process & {
    parentPort?: Parameters<typeof createElectronParentChannel>[0];
  }
).parentPort;
const startupParent = utilityPort
  ? createElectronParentChannel(utilityPort, () => shutdownState.application?.('desktop_quit', 0))
  : process;
startupInstance = createStartupInstanceRuntime(startupParent, () =>
  shutdownState.application?.('parent_disconnected', 1),
);
process.on('SIGTERM', () => shutdownState.application?.('SIGTERM', 0));
process.on('SIGINT', () => shutdownState.application?.('SIGINT', 0));

app.use(lifecycle.middleware);

// 单机服务直接监听回环地址，转发头不能改变客户端或协议身份。
app.set('trust proxy', false);

configureSecurityHeaders(app);

app.use(localRequestBoundary);
if (restoreTrial) {
  app.use((req, res, next) => {
    if (req.method === 'GET' && (req.path === '/ready' || req.path === '/health')) {
      next();
      return;
    }
    res.status(503).json({ success: false, code: 'SQLITE_RESTORE_TRIAL' });
  });
}
app.use(
  createStandaloneFactoryResetRouter(
    startupInstance.boundary,
    apiJsonParser,
    maintenance,
    apiLimiter,
  ),
);
app.use(
  createStandaloneExclusiveRestoreRouter(
    startupInstance.boundary,
    apiJsonParser,
    urlencodedParser,
    maintenance,
    apiLimiter,
  ),
);
app.use(createSharedMaintenanceAdmission(httpWorkDomains, maintenance));

app.use(apiJsonParser);
app.use(urlencodedParser);

// Apply general API rate limiter to all /api routes
app.use('/api', apiLimiter);

// Apply specific login rate limiter
app.use('/api/auth/login', loginLimiter);

app.use(
  '/api/auth/local/full-restore',
  createStandaloneRestoreSharedRouter(startupInstance.boundary),
);
app.use('/api/auth/local', createStandaloneAuthRecoveryRouter(startupInstance.boundary));
app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/suppliers', supplierRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/stocks', stockRoutes);
app.use('/api/stocktakes', stocktakeRoutes);
app.use('/api/finances', financeRoutes);
app.use('/api/dashboard', dashboardRoutes);
const databaseRoutes = createDatabaseRouter(undefined, fileWorkOwnerFor, fileWorkOwnerFor);
app.use('/api/database', databaseRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/logs', logRoutes);
app.use('/api/pending-approvals', pendingRoutes);
app.use('/api/quotes', quoteRoutes);
app.use('/api/deliveries', deliveryRoutes);
app.use('/api/customer-prices', customerPriceRoutes);
app.use('/api/api-access', apiAccessRoutes);
app.use('/api/open/v1', openApiRoutes);
mountRetiredSystemUpdateRoutes(app);
app.use('/api/user-preferences', userPreferencesRoutes);
app.use('/api', apiNotFound);

import errorHandler from './middleware/errorHandler';

// 错误处理中间件
app.use(errorHandler);

// Health check
app.get('/health', (req, res) => {
  res.send('Server is running');
});

const readinessSequelize = {
  async query(sql: string, options?: QueryOptions) {
    const [rows, metadata] = await sequelize.query(sql, options);
    return [rows as Array<Record<string, unknown>>, metadata] as [
      Array<Record<string, unknown>>,
      unknown,
    ];
  },
};

app.get('/ready', async (_req, res) => {
  const readiness = await checkReadiness({
    sequelize: readinessSequelize,
    expectedMigrations: standaloneSqliteBusinessManifest.map(({ file }) => file),
    readAppliedMigrations: () =>
      readStandaloneSqliteMigrationNames(readinessSequelize.query, standaloneSqliteBusinessManifest),
  });
  res.status(readiness.ready ? 200 : 503).json(readiness);
});

// Serve static files in production
if (process.env.NODE_ENV === 'production' || process.env.Pkg === 'true') {
  const clientBuildPath = path.join(__dirname, 'public');
  logger.info('static_frontend_enabled', { clientBuildPath });

  app.use(createOwnedStaticFiles(clientBuildPath, fileWorkOwnerFor));

  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
      const indexPath = path.join(clientBuildPath, 'index.html');
      logger.debug('spa_index_served', { indexPath });
      sendOwnedFile(res, fileWorkOwnerFor(req), indexPath);
    }
  });
} else {
  app.get('/', (req, res) => {
    res.send('Server is running (Development Mode)');
  });
}

const requiredEnvVars = ['CONFIG_DIR', 'JWT_SECRET'];
const missingVars = requiredEnvVars.filter((v) => !process.env[v]);
if (missingVars.length > 0) {
  logger.error('missing_required_env_vars', { missing: missingVars });
  startupInstance?.close();
  process.exit(1);
}

// 路由全部挂载后安装，使用与原生命周期一致的根请求准入状态。
installExpress4RequestWorkAdapter(
  app,
  (req) =>
    lifecycle.state === 'draining' || lifecycle.state === 'stopped'
      ? undefined
      : httpWorkDomains.register(req),
  true,
);

const startServer = async () => {
  if (exitScheduled) {
    startupInstance?.close();
    return;
  }
  try {
    await testConnection();

    if (!restoreTrial) await SchedulerService.init();

    logger.info('server_initialized');
  } catch (error) {
    logger.error('server_startup_dependency_failed', { error });
    shutdownState.application?.('startup_failed', 1);
    return;
  }

  if (!lifecycle.markRunning()) {
    startupInstance?.close();
    return;
  }

  server.listen(port, host, () => {
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('HTTP 服务监听后无法读取 TCP 端口');
    }
    if (lifecycle.state !== 'running') return;
    logger.info('server_listening', { host, port: address.port });
    void startupInstance?.publishAfterListening({ host, port: address.port }).catch(() => {
      if (lifecycle.state === 'running') shutdownState.application?.('startup_handoff_failed', 1);
    });
  });
};

lifecycle.trackStartup(startServer());
