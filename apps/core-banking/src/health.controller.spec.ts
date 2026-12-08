import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import { HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DatabaseService } from './common/database/database.service';
import { AppException } from './common/exceptions/app.exception';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('should return health status ok with database up and a valid timestamp', async () => {
    // Arrange
    const checkHealth = mock.fn(async () => true);
    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: DatabaseService,
          useValue: { checkHealth },
        },
      ],
    }).compile();
    const healthController = moduleRef.get<HealthController>(HealthController);

    // Act
    const result = await healthController.check();

    // Assert
    assert.equal(checkHealth.mock.callCount(), 1);
    assert.equal(result.status, 'ok');
    assert.equal(result.database, 'up');
    assert.ok(result.timestamp);
    assert.ok(!isNaN(Date.parse(result.timestamp)));
  });

  it('should throw 503 DATABASE_UNAVAILABLE when the database health check fails', async () => {
    // Arrange
    const checkHealth = mock.fn(async () => false);
    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: DatabaseService,
          useValue: { checkHealth },
        },
      ],
    }).compile();
    const healthController = moduleRef.get<HealthController>(HealthController);
    let caughtError: unknown;

    // Act
    try {
      await healthController.check();
    } catch (error) {
      caughtError = error;
    }

    // Assert
    assert.equal(checkHealth.mock.callCount(), 1);
    assert.ok(caughtError instanceof AppException);
    assert.equal(caughtError.code, 'DATABASE_UNAVAILABLE');
    assert.equal(caughtError.getStatus(), HttpStatus.SERVICE_UNAVAILABLE);
    assert.equal(caughtError.message, 'ارتباط با پایگاه داده برقرار نیست');
  });
});
