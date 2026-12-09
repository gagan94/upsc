import { INestApplication, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AppConfig, loadConfig } from '../src/common/config';
import type { Db } from '../src/db/db.module';
import { createTestDb } from './db';


export async function createTestApp(
  overrides: { config?: Partial<AppConfig>; controllers?: Function[] } = {},
): Promise<{ app: INestApplication; db: Db; close(): Promise<void> }> {
  const { db, close: closeDb } = await createTestDb();
  const config: AppConfig = {
    ...loadConfig({ DATABASE_URL: 'postgres://test', SUPABASE_URL: 'https://test.supabase.co' }),
    ...overrides.config,
  };
  @Module({ controllers: overrides.controllers as never[] })
  class ExtraModule {}
  const builder = Test.createTestingModule({
    imports: [AppModule.forRoot(config, db), ...(overrides.controllers ? [ExtraModule] : [])],
  });
  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication({ rawBody: true });
  app.useLogger(false);
  configureApp(app);
  await app.init();
  return { app, db, close: async () => { await app.close(); await closeDb(); } };
}
