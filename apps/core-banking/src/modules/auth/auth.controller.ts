import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { RateLimit } from '../../common/throttler/rate-limit.decorator';
import { ApiEndpoint } from '../../docs/api-endpoint.decorator';
import { Authenticated } from './guards/authenticated.decorator';
import { CurrentUser } from './guards/current-user.decorator';
import {
  type AuthMeResponseDto,
  authMeResponseSchema,
  type LoginDto,
  type LoginResponseDto,
  loginResponseSchema,
  loginSchema,
} from './schemas/auth.schema';
import { AuthService } from './services/auth.service';
import type { AuthenticatedUser } from './services/jwt-token.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 5 }, long: { limit: 20 } })
  @ApiEndpoint({
    summary: 'Sign in with username and password',
    description:
      'Verifies user credentials with Argon2id, updates lastLoginAt, and returns a signed HS256 JWT access token valid for 7 days (no refresh token).',
    body: loginSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Signed in successfully',
      message: 'Signed in successfully',
      schema: loginResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.BAD_REQUEST,
        description: 'Request validation failed',
        codes: ['VALIDATION_FAILED'],
      },
      {
        status: HttpStatus.UNAUTHORIZED,
        description: 'Invalid username or password',
        codes: ['INVALID_CREDENTIALS'],
      },
      {
        status: HttpStatus.FORBIDDEN,
        description: 'Account is disabled',
        codes: ['USER_DISABLED'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async login(@Body(new ZodValidationPipe(loginSchema)) body: LoginDto): Promise<LoginResponseDto> {
    return this.authService.login(body.username, body.password);
  }

  @Get('me')
  @Authenticated()
  @RateLimit({ scope: 'endpoint', short: { limit: 20 }, long: { limit: 120 } })
  @ApiEndpoint({
    summary: 'Get current authenticated user',
    description:
      'Returns public profile fields (publicId, username, firstName, lastName, roles) for the authenticated user.',
    response: {
      status: HttpStatus.OK,
      description: 'Current user retrieved successfully',
      message: 'Current user retrieved successfully',
      schema: authMeResponseSchema,
    },
    errors: [
      {
        status: HttpStatus.NOT_FOUND,
        description: 'User account not found',
        codes: ['USER_NOT_FOUND'],
      },
      {
        status: HttpStatus.TOO_MANY_REQUESTS,
        description: 'Endpoint IP rate limit exceeded',
        codes: ['RATE_LIMITED'],
      },
    ],
  })
  async me(@CurrentUser() currentUser: AuthenticatedUser): Promise<AuthMeResponseDto> {
    return this.authService.getCurrentUser(currentUser.publicId);
  }
}
