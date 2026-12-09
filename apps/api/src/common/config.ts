export const APP_CONFIG = 'APP_CONFIG';

export interface AppConfig {
  port: number;
  databaseUrl: string;
  webOrigin: string;
  supabase: { url: string; jwtSecret?: string };
  demoPassword: string;
  production: boolean;
  /** DEMO_MODE=true: mentorship room opens and End session works at any time. */
  demoMode: boolean;
  /** News-service ingestion (HMAC). */
  ingest: { secret: string | undefined; maxBytes: number; markSample: boolean };
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const v = env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  return {
    port: env.PORT ? Number(env.PORT) : 4000,
    databaseUrl: required(env, 'DATABASE_URL'),
    webOrigin: env.WEB_ORIGIN || 'http://localhost:3000',
    supabase: {
      url: required(env, 'SUPABASE_URL'),
      jwtSecret: env.SUPABASE_JWT_SECRET || undefined,
    },
    demoPassword: env.DEMO_PASSWORD ?? '',
    production: env.NODE_ENV === 'production',
    demoMode: env.DEMO_MODE === 'true',
    ingest: {
      secret: env.INGEST_SECRET || undefined,
      maxBytes: env.INGEST_MAX_BYTES ? Number(env.INGEST_MAX_BYTES) : 1048576,
      markSample: env.INGEST_MARK_SAMPLE === 'true',
    },
  };
}
