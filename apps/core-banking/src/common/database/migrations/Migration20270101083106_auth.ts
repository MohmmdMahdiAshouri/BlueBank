import { Migration } from '@mikro-orm/migrations';

export class Migration20270101083106_auth extends Migration {
  override name = 'Migration20270101083106_auth';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "roles" ("id" bigserial primary key, "created_at" timestamptz not null, "updated_at" timestamptz null, "created_by" bigint null, "updated_by" bigint null, "code" varchar(50) not null, "title" varchar(100) not null);`,
    );
    this.addSql(`alter table "roles" add constraint "roles_code_unique" unique ("code");`);
    this.addSql(
      `insert into "roles" ("created_at", "code", "title") values
        (now(), 'GOD', 'مالک سیستم'),
        (now(), 'SUPER_ADMIN', 'مدیر ارشد'),
        (now(), 'ADMIN', 'مدیر'),
        (now(), 'SUPPORTER', 'پشتیبان'),
        (now(), 'CUSTOMER', 'مشتری');`,
    );

    this.addSql(
      `create table "user_roles" ("user_id" bigint not null, "role_id" bigint not null, primary key ("user_id", "role_id"));`,
    );
    this.addSql(`create index "user_roles_role_id_index" on "user_roles" ("role_id");`);

    this.addSql(`drop table if exists "auth_credentials" cascade;`);
    this.addSql(`drop table if exists "auth_sessions" cascade;`);
    this.addSql(`drop table if exists "security_audit_logs" cascade;`);
    this.addSql(`drop table if exists "webauthn_credentials" cascade;`);

    this.addSql(`alter table "users" drop constraint "users_enrollment_id_foreign";`);

    this.addSql(
      `alter table "enrollments" alter column "expires_at" set default now() + interval '1 day';`,
    );

    this.addSql(`alter table "users" drop constraint "users_enrollment_id_unique";`);
    this.addSql(`alter table "users" drop constraint "users_status_check";`);
    this.addSql(`alter table "users" drop column "enrollment_id";`);
    this.addSql(
      `alter table "users" add "username" varchar(30) not null, add "password_hash" text not null, add "last_login_at" timestamptz null;`,
    );
    this.addSql(`alter table "users" add constraint "users_username_unique" unique ("username");`);
    this.addSql(
      `alter table "users" add constraint "users_status_check" check ("status" in ('ACTIVE', 'DISABLED'));`,
    );

    this.addSql(
      `alter table "user_roles" add constraint "user_roles_user_id_foreign" foreign key ("user_id") references "users" ("id") on update no action on delete no action;`,
    );
    this.addSql(
      `alter table "user_roles" add constraint "user_roles_role_id_foreign" foreign key ("role_id") references "roles" ("id") on update no action on delete no action;`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "user_roles" drop constraint "user_roles_role_id_foreign";`);

    this.addSql(
      `create table "auth_credentials" ("created_at" timestamptz(6) not null, "created_by" bigint null, "failed_login_attempts" int not null default 0, "id" bigserial primary key, "locked_until" timestamptz(6) null, "password_hash" text not null, "password_updated_at" timestamptz(6) null, "phone_number" varchar(11) not null, "updated_at" timestamptz(6) null, "updated_by" bigint null, "user_id" bigint not null, "username" varchar(30) not null);`,
    );
    this.addSql(
      `create index "auth_credentials_phone_number_index" on "auth_credentials" ("phone_number");`,
    );
    this.addSql(
      `alter table "auth_credentials" add constraint "auth_credentials_phone_number_unique" unique ("phone_number");`,
    );
    this.addSql(
      `alter table "auth_credentials" add constraint "auth_credentials_user_id_unique" unique ("user_id");`,
    );
    this.addSql(
      `alter table "auth_credentials" add constraint "auth_credentials_username_unique" unique ("username");`,
    );

    this.addSql(
      `create table "auth_sessions" ("created_at" timestamptz(6) not null, "created_by" bigint null, "dpop_jkt" varchar(64) not null, "expires_at" timestamptz(6) not null, "family_id" uuid not null, "id" bigserial primary key, "ip_address" varchar(45) not null, "parent_sid" uuid null, "refresh_token_hash" varchar(64) not null, "revoked_at" timestamptz(6) null, "revoked_reason" varchar(100) null, "rotated_at" timestamptz(6) null, "sid" uuid not null default uuidv7(), "status" text not null default 'ACTIVE', "updated_at" timestamptz(6) null, "updated_by" bigint null, "user_agent" varchar(512) null, "user_id" bigint not null);`,
    );
    this.addSql(`create index "auth_sessions_dpop_jkt_index" on "auth_sessions" ("dpop_jkt");`);
    this.addSql(`create index "auth_sessions_expires_at_index" on "auth_sessions" ("expires_at");`);
    this.addSql(`create index "auth_sessions_family_id_index" on "auth_sessions" ("family_id");`);
    this.addSql(
      `create index "auth_sessions_family_status_index" on "auth_sessions" ("family_id", "status");`,
    );
    this.addSql(
      `alter table "auth_sessions" add constraint "auth_sessions_refresh_token_hash_unique" unique ("refresh_token_hash");`,
    );
    this.addSql(
      `alter table "auth_sessions" add constraint "auth_sessions_sid_unique" unique ("sid");`,
    );
    this.addSql(
      `create index "auth_sessions_user_status_index" on "auth_sessions" ("user_id", "status");`,
    );

    this.addSql(
      `create table "security_audit_logs" ("created_at" timestamptz(6) not null, "created_by" bigint null, "event_type" text not null, "id" bigserial primary key, "ip_address" varchar(45) null, "metadata" jsonb null, "request_id" varchar(64) null, "session_id" uuid null, "updated_at" timestamptz(6) null, "updated_by" bigint null, "user_agent" varchar(512) null, "user_id" bigint null);`,
    );
    this.addSql(
      `create index "security_audit_logs_event_type_index" on "security_audit_logs" ("event_type");`,
    );
    this.addSql(
      `create index "security_audit_logs_session_id_index" on "security_audit_logs" ("session_id");`,
    );
    this.addSql(
      `create index "security_audit_logs_user_id_index" on "security_audit_logs" ("user_id");`,
    );

    this.addSql(
      `create table "webauthn_credentials" ("aaguid" varchar(36) null, "backed_up" boolean not null default false, "counter" bigint not null default '0', "created_at" timestamptz(6) not null, "created_by" bigint null, "credential_id" text not null, "device_name" varchar(100) not null, "device_type" varchar(32) not null default 'singleDevice', "id" bigserial primary key, "last_used_at" timestamptz(6) null, "public_key" bytea not null, "revoked_at" timestamptz(6) null, "transports" jsonb not null, "updated_at" timestamptz(6) null, "updated_by" bigint null, "user_id" bigint not null);`,
    );
    this.addSql(
      `alter table "webauthn_credentials" add constraint "webauthn_credentials_credential_id_unique" unique ("credential_id");`,
    );
    this.addSql(
      `create index "webauthn_credentials_user_id_index" on "webauthn_credentials" ("user_id");`,
    );

    this.addSql(`drop table if exists "user_roles" cascade;`);
    this.addSql(`drop table if exists "roles" cascade;`);

    this.addSql(
      `alter table "enrollments" alter column "expires_at" set default (now() + '1 day'::interval);`,
    );

    this.addSql(`alter table "users" drop constraint "users_username_unique";`);
    this.addSql(`alter table "users" drop constraint "users_status_check";`);
    this.addSql(
      `alter table "users" drop column "username", drop column "password_hash", drop column "last_login_at";`,
    );
    this.addSql(`alter table "users" add "enrollment_id" bigint null;`);
    this.addSql(
      `alter table "users" add constraint "users_enrollment_id_foreign" foreign key ("enrollment_id") references "enrollments" ("id") on delete restrict;`,
    );
    this.addSql(
      `alter table "users" add constraint "users_enrollment_id_unique" unique ("enrollment_id");`,
    );
    this.addSql(
      `alter table "users" add constraint "users_status_check" check ("status" in ('ACTIVE', 'SUSPENDED', 'CLOSED'));`,
    );

    this.addSql(
      `alter table "auth_credentials" add constraint "auth_credentials_user_id_foreign" foreign key ("user_id") references "users" ("id") on delete restrict;`,
    );

    this.addSql(
      `alter table "auth_sessions" add constraint "auth_sessions_user_id_foreign" foreign key ("user_id") references "users" ("id") on delete restrict;`,
    );
    this.addSql(
      `alter table "auth_sessions" add constraint "auth_sessions_status_check" check ("status" in ('ACTIVE', 'ROTATED', 'REVOKED', 'COMPROMISED'));`,
    );

    this.addSql(
      `alter table "security_audit_logs" add constraint "security_audit_logs_event_type_check" check ("event_type" in ('ACCOUNT_PROVISIONED', 'LOGIN_SUCCESS', 'LOGIN_FAILED', 'ACCOUNT_LOCKED', 'PASSKEY_REGISTERED', 'PASSKEY_LOGIN_SUCCESS', 'PASSKEY_LOGIN_FAILED', 'PASSKEY_REVOKED', 'TOKEN_REFRESHED', 'TOKEN_REUSE_DETECTED', 'DPOP_PROOF_REJECTED', 'DPOP_REPLAY_DETECTED', 'STEP_UP_CHALLENGE_CREATED', 'STEP_UP_VERIFIED', 'STEP_UP_FAILED', 'STEP_UP_DYNAMIC_LINK_MISMATCH', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED', 'USERNAME_RECOVERY_REQUESTED', 'USERNAME_RECOVERY_COMPLETED', 'COOLING_OFF_ACTIVATED', 'SESSION_REVOKED', 'ALL_SESSIONS_REVOKED'));`,
    );

    this.addSql(
      `alter table "webauthn_credentials" add constraint "webauthn_credentials_user_id_foreign" foreign key ("user_id") references "users" ("id") on delete restrict;`,
    );
  }
}
