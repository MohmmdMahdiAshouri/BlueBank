import { afterEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';
import { ReflectMetadataProvider } from '@mikro-orm/decorators/legacy';
import { Migrator } from '@mikro-orm/migrations';
import { PostgreSqlDriver, type MikroORM } from '@mikro-orm/postgresql';
import { createMikroOrmCliOptions, createMikroOrmModuleOptions } from './database.config';
import { DatabaseService } from './database.service';

describe('Database configuration and DatabaseService', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('builds shared NestJS and CLI MikroORM options without schema sync and with empty discovery enabled', () => {
    // Arrange
    const clientUrl = 'postgresql://bluebank:bluebank@localhost:5432/bluebank';

    // Act
    const moduleOptions = createMikroOrmModuleOptions(clientUrl);
    const cliOptions = createMikroOrmCliOptions(clientUrl);

    // Assert
    assert.equal(moduleOptions.driver, PostgreSqlDriver);
    assert.equal(moduleOptions.clientUrl, clientUrl);
    assert.equal(moduleOptions.metadataProvider, ReflectMetadataProvider);
    assert.equal(moduleOptions.forceUtcTimezone, true);
    assert.equal(moduleOptions.autoLoadEntities, true);
    assert.deepEqual(moduleOptions.discovery, { warnWhenNoEntities: false });
    assert.deepEqual(moduleOptions.extensions, [Migrator]);
    assert.deepEqual(moduleOptions.migrations, {
      path: './dist/common/database/migrations',
      pathTs: './src/common/database/migrations',
    });
    assert.equal(moduleOptions.ensureDatabase, false);
    assert.equal(moduleOptions.ensureIndexes, false);
    assert.deepEqual(moduleOptions.driverOptions, {
      connectionTimeoutMillis: 2000,
      query_timeout: 5000,
    });

    assert.equal(cliOptions.driver, PostgreSqlDriver);
    assert.equal(cliOptions.clientUrl, clientUrl);
    assert.equal(cliOptions.metadataProvider, ReflectMetadataProvider);
    assert.equal(cliOptions.forceUtcTimezone, true);
    assert.deepEqual(cliOptions.entities, ['./dist/**/*.entity.js']);
    assert.deepEqual(cliOptions.entitiesTs, ['./src/**/*.entity.ts']);
    assert.deepEqual(cliOptions.discovery, { warnWhenNoEntities: false });
    assert.deepEqual(cliOptions.extensions, [Migrator]);
    assert.deepEqual(cliOptions.migrations, moduleOptions.migrations);
    assert.equal(cliOptions.ensureDatabase, false);
    assert.equal(cliOptions.ensureIndexes, false);
    assert.deepEqual(cliOptions.driverOptions, {
      connectionTimeoutMillis: 2000,
    });
  });

  it('verifyConnection connects, verifies connection, and returns true when PostgreSQL is reachable', async () => {
    // Arrange
    const logSpy = mock.method(Logger.prototype, 'log', () => undefined);
    const connect = mock.fn(async () => undefined);
    const checkConnection = mock.fn(async () => ({ ok: true as const }));
    const orm = { connect, checkConnection } as unknown as MikroORM;
    const service = new DatabaseService(orm);

    // Act
    const connected = await service.verifyConnection();

    // Assert
    assert.equal(connected, true);
    assert.equal(connect.mock.callCount(), 1);
    assert.equal(checkConnection.mock.callCount(), 1);
    assert.equal(logSpy.mock.callCount(), 1);
  });

  it('verifyConnection logs an error and returns false when PostgreSQL check fails or throws', async () => {
    // Arrange
    const errorSpy = mock.method(Logger.prototype, 'error', () => undefined);
    const failingOrm = {
      connect: mock.fn(async () => undefined),
      checkConnection: mock.fn(async () => ({ ok: false as const, reason: 'auth failed' })),
    } as unknown as MikroORM;
    const throwingOrm = {
      connect: mock.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
      checkConnection: mock.fn(async () => ({ ok: true as const })),
    } as unknown as MikroORM;
    const failingService = new DatabaseService(failingOrm);
    const throwingService = new DatabaseService(throwingOrm);

    // Act
    const failedResult = await failingService.verifyConnection();
    const thrownResult = await throwingService.verifyConnection();

    // Assert
    assert.equal(failedResult, false);
    assert.equal(thrownResult, false);
    assert.equal(errorSpy.mock.callCount(), 2);
  });

  it('checkHealth returns true when SELECT 1 succeeds and false when query fails or times out', async () => {
    // Arrange
    mock.method(Logger.prototype, 'error', () => undefined);
    const healthyOrm = {
      driver: {
        getConnection: () => ({
          execute: mock.fn(async () => ({ '?column?': 1 })),
        }),
      },
    } as unknown as MikroORM;
    const failingOrm = {
      driver: {
        getConnection: () => ({
          execute: mock.fn(async () => {
            throw new Error('connection terminated');
          }),
        }),
      },
    } as unknown as MikroORM;
    const hangingOrm = {
      driver: {
        getConnection: () => ({
          execute: mock.fn(() => new Promise(() => undefined)),
        }),
      },
    } as unknown as MikroORM;

    const healthyService = new DatabaseService(healthyOrm);
    const failingService = new DatabaseService(failingOrm);
    const hangingService = new DatabaseService(hangingOrm);

    // Act
    const healthy = await healthyService.checkHealth(200);
    const failed = await failingService.checkHealth(200);
    const timedOut = await hangingService.checkHealth(25);

    // Assert
    assert.equal(healthy, true);
    assert.equal(failed, false);
    assert.equal(timedOut, false);
  });
});
