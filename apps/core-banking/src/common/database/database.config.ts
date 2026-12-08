import { resolve } from 'node:path';
import { Migrator } from '@mikro-orm/migrations';
import type { MikroOrmModuleOptions } from '@mikro-orm/nestjs';
import { PostgreSqlDriver, type Options as PostgreSqlOptions } from '@mikro-orm/postgresql';

const APP_ROOT = resolve(__dirname, '../../..');

function createBaseMikroOrmOptions(clientUrl: string): PostgreSqlOptions {
  return {
    driver: PostgreSqlDriver,
    clientUrl,
    baseDir: APP_ROOT,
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
  };
}

export function createMikroOrmModuleOptions(
  clientUrl: string,
): MikroOrmModuleOptions<PostgreSqlDriver> {
  return {
    ...createBaseMikroOrmOptions(clientUrl),
    autoLoadEntities: true,
  };
}

export function createMikroOrmCliOptions(clientUrl: string): PostgreSqlOptions {
  return {
    ...createBaseMikroOrmOptions(clientUrl),
    entities: ['./dist/**/*.entity.js'],
    entitiesTs: ['./src/**/*.entity.ts'],
  };
}
