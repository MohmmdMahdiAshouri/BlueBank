import { defineConfig } from '@mikro-orm/postgresql';
import { createMikroOrmCliOptions } from './common/database/database.config';
import { loadEnv } from './config/env.config';

const env = loadEnv();

export default defineConfig(createMikroOrmCliOptions(env.DATABASE_URL));
