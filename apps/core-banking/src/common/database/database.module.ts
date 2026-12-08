import { Global, Module, OnModuleInit } from '@nestjs/common';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { PostgreSqlDriver } from '@mikro-orm/postgresql';
import { AppConfigService } from '../../config/app-config.service';
import { createMikroOrmModuleOptions } from './database.config';
import { DatabaseService } from './database.service';

@Global()
@Module({
  imports: [
    MikroOrmModule.forRootAsync({
      driver: PostgreSqlDriver,
      inject: [AppConfigService],
      useFactory: (appConfigService: AppConfigService) =>
        createMikroOrmModuleOptions(appConfigService.get('DATABASE_URL')),
    }),
  ],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule implements OnModuleInit {
  constructor(private readonly databaseService: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    await this.databaseService.verifyConnection();
  }
}
