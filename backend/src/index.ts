import { env } from './config/env';
import { logger } from './config/logger';
import { initSentry, captureException } from './config/sentry';
import { connectRedis, disconnectRedis } from './config/redis';
import { initStreamService, shutdownStreamService } from './services/stream.service';
import { createRateLimiters } from './config/rate-limiter';
import { createApp } from './app';

initSentry();

// ─── Bootstrap ───────────────────────────────────────────────
const bootstrap = async (): Promise<void> => {
  // Attempt Redis connection (non-blocking — app works without it)
  await connectRedis();
  await initStreamService();

  // Create rate limiters AFTER Redis connection attempt
  // so they can detect Redis status and choose the right store
  const app = createApp(createRateLimiters());

  // ─── Start Server ────────────────────────────────────────────
  app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Server is running');
  });
};

const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
  logger.info({ signal }, 'Shutting down');
  await shutdownStreamService();
  await disconnectRedis();
  process.exit(exitCode);
};

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled promise rejection');
  captureException(reason, { tags: { origin: 'unhandledRejection' } });
});

process.on('uncaughtException', (err) => {
  logger.error({ err }, 'Uncaught exception');
  captureException(err, { tags: { origin: 'uncaughtException' } });
  void shutdown('uncaughtException', 1);
});

bootstrap().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  captureException(err, { tags: { origin: 'bootstrap' } });
  process.exit(1);
});
