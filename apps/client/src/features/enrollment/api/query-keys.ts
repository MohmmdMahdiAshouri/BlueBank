export const enrollmentKeys = {
  all: ['enrollment'] as const,
  details: (publicId: string) => [...enrollmentKeys.all, publicId, 'details'] as const,
  occupations: () => [...enrollmentKeys.all, 'occupations'] as const,
};
