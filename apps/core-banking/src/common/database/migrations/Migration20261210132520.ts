import { Migration } from '@mikro-orm/migrations';

export class Migration20261210132520 extends Migration {
  override name = 'Migration20261210132520';

  override up(): void | Promise<void> {
    this.addSql(
      `alter table "enrollments" add "public_id" uuid not null default uuidv7(), add "expires_at" timestamptz not null default now() + interval '1 day', add "status" text not null default 'INITIAL', add "current_step" text not null default 'NATIONAL_CODE', add "version" int not null default 1, add "national_code" varchar(10) null, add "first_name" varchar(50) null, add "last_name" varchar(50) null, add "birth_date" date null, add "referral_code" varchar(20) null, add "username" varchar(30) null, add "password_hash" text null, add "occupation" varchar(100) null, add "video_key" varchar(500) null;`,
    );
    this.addSql(
      `alter table "enrollments" add constraint "enrollments_public_id_unique" unique ("public_id");`,
    );
    this.addSql(
      `create unique index "enrollments_username_active_unique" on "enrollments" ("username") where username is not null and status <> 'EXPIRED';`,
    );
    this.addSql(
      `create unique index "enrollments_national_code_active_unique" on "enrollments" ("national_code") where national_code is not null and status <> 'EXPIRED';`,
    );
    this.addSql(
      `create unique index "enrollments_phone_number_active_unique" on "enrollments" ("phone_number") where status <> 'EXPIRED';`,
    );
    this.addSql(
      `alter table "enrollments" add constraint "enrollments_status_check" check ("status" in ('INITIAL', 'IN_PROGRESS', 'PENDING_REVIEW', 'EXPIRED', 'REJECTED', 'APPROVED'));`,
    );
    this.addSql(
      `alter table "enrollments" add constraint "enrollments_current_step_check" check ("current_step" in ('NATIONAL_CODE', 'FULL_NAME', 'BIRTH_DATE', 'REFERRAL_CODE', 'USERNAME', 'PASSWORD', 'OCCUPATION', 'VIDEO_VERIFICATION', 'COMPLETED'));`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "enrollments" drop constraint "enrollments_public_id_unique";`);
    this.addSql(`drop index "enrollments_username_active_unique";`);
    this.addSql(`drop index "enrollments_national_code_active_unique";`);
    this.addSql(`drop index "enrollments_phone_number_active_unique";`);
    this.addSql(`alter table "enrollments" drop constraint "enrollments_status_check";`);
    this.addSql(`alter table "enrollments" drop constraint "enrollments_current_step_check";`);
    this.addSql(
      `alter table "enrollments" drop column "public_id", drop column "expires_at", drop column "status", drop column "current_step", drop column "version", drop column "national_code", drop column "first_name", drop column "last_name", drop column "birth_date", drop column "referral_code", drop column "username", drop column "password_hash", drop column "occupation", drop column "video_key";`,
    );
  }
}
