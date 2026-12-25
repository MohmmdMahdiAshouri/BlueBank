import type { JobOption } from '../api/types';

export const ENROLLMENT_JOBS: readonly JobOption[] = [
  { id: 'exporter-importer', title: 'صادرکننده / واردکننده (بازرگان)' },
  { id: 'wholesaler', title: 'عمده فروش' },
  { id: 'medical-technician', title: 'تکنسین پزشکی / کارشناس فنی مسائل پزشکی' },
  { id: 'scientist-researcher', title: 'طراح و تحلیلگر علمی / فنی / پژوهشگر' },
  { id: 'luxury-dealer', title: 'فروشنده اشیا گرانبها (فرش، عتیقه و ..)' },
  { id: 'artist', title: 'هنرمند (فیلمساز، نقاش، مجسمه ساز و ...)' },
  { id: 'athlete-journalist', title: 'ورزشکار حرفه ای / خبرنگار' },
  { id: 'executive', title: 'رییس / مدیر عامل / معاون' },
  { id: 'money-changer', title: 'صراف' },
  { id: 'driver', title: 'راننده' },
  { id: 'educator', title: 'آموزگار / دبیر / مدرس دانشگاه / مربی' },
  { id: 'employee', title: 'کارمند / کارشناس' },
  { id: 'software-engineer', title: 'مهندس نرم‌افزار / برنامه‌نویس' },
  { id: 'physician', title: 'پزشک / دندانپزشک / داروساز' },
  { id: 'lawyer', title: 'وکیل / مشاور حقوقی' },
  { id: 'accountant', title: 'حسابدار / حسابرس' },
  { id: 'student', title: 'دانشجو / دانش‌آموز' },
  { id: 'freelancer', title: 'آزادکار / فریلنسر' },
  { id: 'homemaker', title: 'خانه‌دار' },
  { id: 'retired', title: 'بازنشسته' },
] as const;

export function filterJobs(query: string): readonly JobOption[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return ENROLLMENT_JOBS;
  }

  return ENROLLMENT_JOBS.filter((job) => job.title.toLowerCase().includes(normalized));
}
