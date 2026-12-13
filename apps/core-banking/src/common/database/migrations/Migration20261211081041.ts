import { Migration } from '@mikro-orm/migrations';

export class Migration20261211081041 extends Migration {
  override name = 'Migration20261211081041';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "security_audit_logs" ("id" bigserial primary key, "created_at" timestamptz not null, "updated_at" timestamptz null, "created_by" bigint null, "updated_by" bigint null, "user_id" bigint null, "session_id" uuid null, "event_type" text not null, "ip_address" varchar(45) null, "user_agent" varchar(512) null, "request_id" varchar(64) null, "metadata" jsonb null);`,
    );
    this.addSql(
      `create index "security_audit_logs_user_id_index" on "security_audit_logs" ("user_id");`,
    );
    this.addSql(
      `create index "security_audit_logs_session_id_index" on "security_audit_logs" ("session_id");`,
    );
    this.addSql(
      `create index "security_audit_logs_event_type_index" on "security_audit_logs" ("event_type");`,
    );

    this.addSql(
      `create table "users" ("id" bigserial primary key, "created_at" timestamptz not null, "updated_at" timestamptz null, "created_by" bigint null, "updated_by" bigint null, "public_id" uuid not null default uuidv7(), "enrollment_id" bigint null, "phone_number" varchar(11) not null, "national_code" varchar(10) null, "first_name" varchar(50) null, "last_name" varchar(50) null, "birth_date" date null, "status" text not null default 'ACTIVE');`,
    );
    this.addSql(
      `alter table "users" add constraint "users_public_id_unique" unique ("public_id");`,
    );
    this.addSql(
      `alter table "users" add constraint "users_enrollment_id_unique" unique ("enrollment_id");`,
    );
    this.addSql(
      `alter table "users" add constraint "users_phone_number_unique" unique ("phone_number");`,
    );
    this.addSql(
      `alter table "users" add constraint "users_national_code_unique" unique ("national_code");`,
    );

    this.addSql(
      `create table "auth_sessions" ("id" bigserial primary key, "created_at" timestamptz not null, "updated_at" timestamptz null, "created_by" bigint null, "updated_by" bigint null, "sid" uuid not null default uuidv7(), "user_id" bigint not null, "family_id" uuid not null, "parent_sid" uuid null, "refresh_token_hash" varchar(64) not null, "dpop_jkt" varchar(64) not null, "user_agent" varchar(512) null, "ip_address" varchar(45) not null, "status" text not null default 'ACTIVE', "expires_at" timestamptz not null, "rotated_at" timestamptz null, "revoked_at" timestamptz null, "revoked_reason" varchar(100) null);`,
    );
    this.addSql(
      `alter table "auth_sessions" add constraint "auth_sessions_sid_unique" unique ("sid");`,
    );
    this.addSql(`create index "auth_sessions_family_id_index" on "auth_sessions" ("family_id");`);
    this.addSql(
      `alter table "auth_sessions" add constraint "auth_sessions_refresh_token_hash_unique" unique ("refresh_token_hash");`,
    );
    this.addSql(`create index "auth_sessions_dpop_jkt_index" on "auth_sessions" ("dpop_jkt");`);
    this.addSql(`create index "auth_sessions_expires_at_index" on "auth_sessions" ("expires_at");`);
    this.addSql(
      `create index "auth_sessions_family_status_index" on "auth_sessions" ("family_id", "status");`,
    );
    this.addSql(
      `create index "auth_sessions_user_status_index" on "auth_sessions" ("user_id", "status");`,
    );

    this.addSql(
      `create table "auth_credentials" ("id" bigserial primary key, "created_at" timestamptz not null, "updated_at" timestamptz null, "created_by" bigint null, "updated_by" bigint null, "user_id" bigint not null, "username" varchar(30) not null, "phone_number" varchar(11) not null, "password_hash" text not null, "password_updated_at" timestamptz null, "failed_login_attempts" int not null default 0, "locked_until" timestamptz null);`,
    );
    this.addSql(
      `alter table "auth_credentials" add constraint "auth_credentials_user_id_unique" unique ("user_id");`,
    );
    this.addSql(
      `alter table "auth_credentials" add constraint "auth_credentials_username_unique" unique ("username");`,
    );
    this.addSql(
      `create index "auth_credentials_phone_number_index" on "auth_credentials" ("phone_number");`,
    );
    this.addSql(
      `alter table "auth_credentials" add constraint "auth_credentials_phone_number_unique" unique ("phone_number");`,
    );

    this.addSql(
      `create table "webauthn_credentials" ("id" bigserial primary key, "created_at" timestamptz not null, "updated_at" timestamptz null, "created_by" bigint null, "updated_by" bigint null, "user_id" bigint not null, "credential_id" text not null, "public_key" bytea not null, "counter" bigint not null default '0', "transports" jsonb not null, "device_type" varchar(32) not null default 'singleDevice', "backed_up" boolean not null default false, "aaguid" varchar(36) null, "device_name" varchar(100) not null, "revoked_at" timestamptz null, "last_used_at" timestamptz null);`,
    );
    this.addSql(
      `create index "webauthn_credentials_user_id_index" on "webauthn_credentials" ("user_id");`,
    );
    this.addSql(
      `alter table "webauthn_credentials" add constraint "webauthn_credentials_credential_id_unique" unique ("credential_id");`,
    );

    this.addSql(
      `alter table "security_audit_logs" add constraint "security_audit_logs_event_type_check" check ("event_type" in ('ACCOUNT_PROVISIONED', 'LOGIN_SUCCESS', 'LOGIN_FAILED', 'ACCOUNT_LOCKED', 'PASSKEY_REGISTERED', 'PASSKEY_LOGIN_SUCCESS', 'PASSKEY_LOGIN_FAILED', 'PASSKEY_REVOKED', 'TOKEN_REFRESHED', 'TOKEN_REUSE_DETECTED', 'DPOP_PROOF_REJECTED', 'DPOP_REPLAY_DETECTED', 'STEP_UP_CHALLENGE_CREATED', 'STEP_UP_VERIFIED', 'STEP_UP_FAILED', 'STEP_UP_DYNAMIC_LINK_MISMATCH', 'PASSWORD_RESET_REQUESTED', 'PASSWORD_RESET_COMPLETED', 'USERNAME_RECOVERY_REQUESTED', 'USERNAME_RECOVERY_COMPLETED', 'COOLING_OFF_ACTIVATED', 'SESSION_REVOKED', 'ALL_SESSIONS_REVOKED'));`,
    );

    this.addSql(
      `alter table "users" add constraint "users_enrollment_id_foreign" foreign key ("enrollment_id") references "enrollments" ("id") on delete restrict;`,
    );
    this.addSql(
      `alter table "users" add constraint "users_status_check" check ("status" in ('ACTIVE', 'SUSPENDED', 'CLOSED'));`,
    );

    this.addSql(
      `alter table "auth_sessions" add constraint "auth_sessions_user_id_foreign" foreign key ("user_id") references "users" ("id") on delete restrict;`,
    );
    this.addSql(
      `alter table "auth_sessions" add constraint "auth_sessions_status_check" check ("status" in ('ACTIVE', 'ROTATED', 'REVOKED', 'COMPROMISED'));`,
    );

    this.addSql(
      `alter table "auth_credentials" add constraint "auth_credentials_user_id_foreign" foreign key ("user_id") references "users" ("id") on delete restrict;`,
    );

    this.addSql(
      `alter table "webauthn_credentials" add constraint "webauthn_credentials_user_id_foreign" foreign key ("user_id") references "users" ("id") on delete restrict;`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "auth_sessions" drop constraint "auth_sessions_user_id_foreign";`);
    this.addSql(
      `alter table "auth_credentials" drop constraint "auth_credentials_user_id_foreign";`,
    );
    this.addSql(
      `alter table "webauthn_credentials" drop constraint "webauthn_credentials_user_id_foreign";`,
    );

    this.addSql(`drop table if exists "security_audit_logs" cascade;`);
    this.addSql(`drop table if exists "users" cascade;`);
    this.addSql(`drop table if exists "auth_sessions" cascade;`);
    this.addSql(`drop table if exists "auth_credentials" cascade;`);
    this.addSql(`drop table if exists "webauthn_credentials" cascade;`);
  }
}
