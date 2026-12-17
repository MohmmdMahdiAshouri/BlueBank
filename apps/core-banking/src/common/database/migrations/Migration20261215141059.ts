import { Migration } from '@mikro-orm/migrations';

export class Migration20261215141059 extends Migration {
  override name = 'Migration20261215141059';

  override up(): void | Promise<void> {
    this.addSql(
      `create table "occupations" ("id" bigserial primary key, "created_at" timestamptz not null, "updated_at" timestamptz null, "created_by" bigint null, "updated_by" bigint null, "code" varchar(64) not null, "title" varchar(100) not null, "category" varchar(64) not null, "sort_order" int not null default 0, "is_active" boolean not null default true);`,
    );
    this.addSql(
      `alter table "occupations" add constraint "occupations_code_unique" unique ("code");`,
    );
    this.addSql(
      `alter table "occupations" add constraint "occupations_title_unique" unique ("title");`,
    );
    this.addSql(
      `insert into "occupations" ("created_at", "code", "title", "category", "sort_order", "is_active") values
        (now(), 'PUBLIC_SECTOR_EMPLOYEE', 'کارمند بخش دولتی', 'مشاغل کارمندی و دولتی', 1, true),
        (now(), 'PRIVATE_SECTOR_EMPLOYEE', 'کارمند بخش خصوصی', 'مشاغل کارمندی و دولتی', 2, true),
        (now(), 'TEACHER_ACADEMIC', 'معلم / فرهنگی / استاد دانشگاه', 'مشاغل کارمندی و دولتی', 3, true),
        (now(), 'ARMED_FORCES', 'نیروهای مسلح / نظامی', 'مشاغل کارمندی و دولتی', 4, true),
        (now(), 'RETIRED', 'بازنشسته', 'مشاغل کارمندی و دولتی', 5, true),
        (now(), 'SELF_EMPLOYED', 'شغل آزاد / خویش‌فرما', 'مشاغل آزاد، تخصصی و فنی', 6, true),
        (now(), 'MERCHANT_SHOPKEEPER', 'کاسب / مغازه‌دار / بازرگان', 'مشاغل آزاد، تخصصی و فنی', 7, true),
        (now(), 'SOFTWARE_IT_SPECIALIST', 'برنامه‌نویس / متخصص فناوری اطلاعات (IT)', 'مشاغل آزاد، تخصصی و فنی', 8, true),
        (now(), 'ENGINEER', 'مهندس', 'مشاغل آزاد، تخصصی و فنی', 9, true),
        (now(), 'MEDICAL_STAFF', 'پزشک / پرستار / کادر درمان', 'مشاغل آزاد، تخصصی و فنی', 10, true),
        (now(), 'LAWYER_LEGAL_ADVISOR', 'وکیل / مشاور حقوقی', 'مشاغل آزاد، تخصصی و فنی', 11, true),
        (now(), 'DESIGNER_ARTIST_MEDIA', 'طراح / هنرمند / فعال رسانه‌ای', 'مشاغل آزاد، تخصصی و فنی', 12, true),
        (now(), 'MARKETER_SALESPERSON', 'بازاریاب / فروشنده', 'مشاغل آزاد، تخصصی و فنی', 13, true),
        (now(), 'DRIVER', 'راننده (تاکسی، اینترنتی، حمل‌ونقل)', 'مشاغل آزاد، تخصصی و فنی', 14, true),
        (now(), 'WORKER', 'کارگر (ساده یا ماهر)', 'مشاغل آزاد، تخصصی و فنی', 15, true),
        (now(), 'FARMER_RANCHER', 'کشاورز / دامدار', 'مشاغل آزاد، تخصصی و فنی', 16, true),
        (now(), 'UNIVERSITY_STUDENT', 'دانشجو', 'سایر وضعیت‌ها', 17, true),
        (now(), 'SCHOOL_STUDENT', 'دانش‌آموز', 'سایر وضعیت‌ها', 18, true),
        (now(), 'HOMEMAKER', 'خانه‌دار', 'سایر وضعیت‌ها', 19, true),
        (now(), 'CLERGY', 'روحانی', 'سایر وضعیت‌ها', 20, true),
        (now(), 'UNEMPLOYED', 'فاقد شغل / بیکار', 'سایر وضعیت‌ها', 21, true),
        (now(), 'OTHER', 'سایر', 'سایر وضعیت‌ها', 22, true);`,
    );

    this.addSql(`alter table "enrollments" drop column "occupation";`);
    this.addSql(`alter table "enrollments" add "occupation_id" bigint null;`);
    this.addSql(
      `alter table "enrollments" add constraint "enrollments_occupation_id_foreign" foreign key ("occupation_id") references "occupations" ("id") on delete restrict;`,
    );
    this.addSql(
      `alter table "enrollments" alter column "expires_at" set default now() + interval '1 day';`,
    );
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "enrollments" drop constraint "enrollments_occupation_id_foreign";`);

    this.addSql(`drop table if exists "occupations" cascade;`);

    this.addSql(`alter table "enrollments" drop column "occupation_id";`);
    this.addSql(`alter table "enrollments" add "occupation" varchar(100) null;`);
    this.addSql(
      `alter table "enrollments" alter column "expires_at" set default (now() + '1 day'::interval);`,
    );
  }
}
