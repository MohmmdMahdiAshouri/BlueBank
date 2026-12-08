import { Injectable, Logger } from '@nestjs/common';
import { MikroORM } from '@mikro-orm/postgresql';

const HEALTH_CHECK_TIMEOUT_MS = 2000;

@Injectable()
export class DatabaseService {
  private readonly logger = new Logger(DatabaseService.name);

  constructor(private readonly orm: MikroORM) {}

  async verifyConnection(): Promise<boolean> {
    try {
      await this.orm.connect();
      const result = await this.orm.checkConnection();
      if (!result.ok) {
        this.logger.error(
          `PostgreSQL connection check failed: ${result.reason ?? 'unknown error'}`,
        );
        return false;
      }

      this.logger.log('PostgreSQL connection is ready');
      return true;
    } catch (error) {
      this.logger.error(
        `PostgreSQL connection error: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return false;
    }
  }

  async checkHealth(timeoutMs: number = HEALTH_CHECK_TIMEOUT_MS): Promise<boolean> {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;

    const pingPromise = (async (): Promise<boolean> => {
      await this.orm.driver.getConnection().execute('SELECT 1', [], 'get');
      return true;
    })();

    pingPromise.catch(() => undefined);

    const timeoutPromise = new Promise<boolean>((resolve) => {
      timeoutId = setTimeout(() => {
        this.logger.error(`PostgreSQL health check timed out after ${timeoutMs}ms`);
        resolve(false);
      }, timeoutMs);
    });

    try {
      return await Promise.race([pingPromise, timeoutPromise]);
    } catch (error) {
      this.logger.error(
        `PostgreSQL health check failed: ${error instanceof Error ? error.message : String(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      return false;
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }
  }
}
