import { Migration } from '@mikro-orm/migrations';

export class Migration20261208191038 extends Migration {
  override name = 'Migration20261208191038';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "enrollments" ("id" bigserial primary key, "created_at" timestamptz not null, "updated_at" timestamptz null, "created_by" bigint null, "updated_by" bigint null, "phone_number" varchar(16) not null);`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "enrollments" cascade;`);
  }
}
