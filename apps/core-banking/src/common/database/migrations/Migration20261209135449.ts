import { Migration } from '@mikro-orm/migrations';

export class Migration20261209135449 extends Migration {
  override name = 'Migration20261209135449';

  override up(): void | Promise<void> {
    this.addSql(
      `alter table "enrollments" alter column "phone_number" type varchar(11) using ("phone_number"::varchar(11));`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(
      `alter table "enrollments" alter column "phone_number" type varchar(16) using ("phone_number"::varchar(16));`,
    );
  }
}
