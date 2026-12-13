import { SetMetadata } from '@nestjs/common';

export const AUTH_REQUIRED_SCOPES_KEY = 'AUTH:REQUIRED_SCOPES';

export const RequireScopes = (...scopes: string[]) => SetMetadata(AUTH_REQUIRED_SCOPES_KEY, scopes);
