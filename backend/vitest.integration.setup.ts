/**
 * Environment for the database tests, so they can import services and the app. Every provider is set here, over
 * anything in a local `.env`, so a test can never reach a real account.
 */
const database = process.env.TEST_DATABASE_URL;
if (!database) throw new Error('TEST_DATABASE_URL is not set');
const redis = process.env.TEST_REDIS_URL;
// Named, never guessed: a default could be the Redis of a stack that holds real data.
if (!redis) throw new Error('TEST_REDIS_URL is not set');

Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: database,
  REDIS_URL: redis,
  JWT_ACCESS_SECRET: 'itest-access-secret-not-for-production',
  JWT_REFRESH_SECRET: 'itest-refresh-secret-not-for-production',
  STORAGE_DRIVER: 'local',
  SMS_DRIVER: 'log',
  VIDEO_DRIVER: 'local',
  PAYHERE_DRIVER: 'mock',
  CLOCK_DRIVER: 'system',
  R2_ENDPOINT: 'http://127.0.0.1:1',
  R2_PRESIGN_ENDPOINT: 'http://127.0.0.1:1',
  R2_ACCESS_KEY_ID: 'fixture',
  R2_SECRET_ACCESS_KEY: 'fixture',
  R2_BUCKET_NAME: 'fixture-private',
  R2_PUBLIC_BUCKET_NAME: 'fixture-public',
  R2_PUBLIC_URL: 'http://127.0.0.1:1',
  BUNNY_API_KEY: '',
  ZOOM_ACCOUNT_ID: '',
  ZOOM_CLIENT_ID: '',
  ZOOM_CLIENT_SECRET: '',
  ZOOM_SDK_KEY: 'fixture',
  ZOOM_SDK_SECRET: 'fixture',
  ZOOM_WEBHOOK_SECRET: 'fixture-zoom-secret',
  PAYHERE_MERCHANT_ID: 'fixture',
  PAYHERE_MERCHANT_SECRET: 'fixture',
  NOTIFY_SEND_URL: 'http://127.0.0.1:1',
  NOTIFY_API_KEY: '',
  SENTRY_DSN: '',
  RATE_LIMIT_GLOBAL_ANON_MAX: '100000',
  RATE_LIMIT_GLOBAL_USER_MAX: '100000',
  RATE_LIMIT_LOGIN_ACCOUNT_MAX: '100000',
  RATE_LIMIT_LOGIN_IP_MAX: '100000',
  RATE_LIMIT_REFRESH_MAX: '100000',
});
