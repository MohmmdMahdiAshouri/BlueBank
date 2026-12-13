import { SetMetadata } from '@nestjs/common';

export const AUTH_IS_PUBLIC_KEY = 'AUTH:IS_PUBLIC';

export const Public = () => SetMetadata(AUTH_IS_PUBLIC_KEY, true);
