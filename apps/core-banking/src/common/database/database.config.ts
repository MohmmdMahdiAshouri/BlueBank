import { resolve } from 'node:path';
import { ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';
import { Migrator } from '@mikro-orm/migrations';
import type { MikroOrmModuleOptions } from '@mikro-orm/nestjs';
import { PostgreSqlDriver, type Options as PostgreSqlOptions } from '@mikro-orm/postgresql';

const APP_ROOT = resolve(__dirname, '../../..');
const PG_CONNECTION_TIMEOUT_MS = 2000;
const PG_QUERY_TIMEOUT_MS = 5000;

function createBaseMikroOrmOptions(clientUrl: string): PostgreSqlOptions {
  return {
    driver: PostgreSqlDriver,
    clientUrl,
    baseDir: APP_ROOT,
    metadataProvider: ReflectMetadataProvider,
    forceUtcTimezone: true,
    discovery: {
      warnWhenNoEntities: false,
    },
    extensions: [Migrator],
    migrations: {
      path: './dist/common/database/migrations',
      pathTs: './src/common/database/migrations',
    },
    ensureDatabase: false,
    ensureIndexes: false,
    driverOptions: {
      connectionTimeoutMillis: PG_CONNECTION_TIMEOUT_MS,
    },
  };
}

export function createMikroOrmModuleOptions(
  clientUrl: string,
): MikroOrmModuleOptions<PostgreSqlDriver> {
  const baseOptions = createBaseMikroOrmOptions(clientUrl);

  return {
    ...baseOptions,
    autoLoadEntities: true,
    driverOptions: {
      ...baseOptions.driverOptions,
      query_timeout: PG_QUERY_TIMEOUT_MS,
    },
  };
}

export function createMikroOrmCliOptions(clientUrl: string): PostgreSqlOptions {
  return {
    ...createBaseMikroOrmOptions(clientUrl),
    entities: ['./dist/**/*.entity.js'],
    entitiesTs: ['./src/**/*.entity.ts'],
  };
}
