import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { JWK } from 'jose';
import { AppException } from '../../../common/exceptions/app.exception';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { BypassResult } from '../../../common/result/result.decorators';
import { RateLimit } from '../../../common/throttler/rate-limit.decorator';
import { AppConfigService } from '../../../config/app-config.service';
import { ApiEndpoint } from '../../../docs/api-endpoint.decorator';
import { clearRefreshTokenCookie, setRefreshTokenCookie } from '../crypto/refresh-cookie.util';
import { extractRequestClientMeta } from '../crypto/request-meta.util';
import { CurrentAuth } from '../decorators/current-auth.decorator';
import { Public } from '../decorators/public.decorator';
import type { AuthContext } from '../interfaces/auth-context.interface';
import {
  type AuthSessionItemResponseDto,
  authSessionListResponseSchema,
  type AuthTokenResponseDto,
  authTokenResponseSchema,
} from '../schemas/auth-response.schema';
import { type LoginDto, loginSchema } from '../schemas/login.schema';
import { AuthService } from '../services/auth.service';
import { DpopProofService } from '../services/dpop-proof.service';
import { TokenKeyService } from '../services/token-key.service';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly dpopProofService: DpopProofService,
    private readonly tokenKeyService: TokenKeyService,
    private readonly appConfigService: AppConfigService,
  ) {}

  @Public()
  @BypassResult()
  @SkipThrottle({ short: true, long: true })
  @Get('.well-known/jwks.json')
  @ApiEndpoint({
    summary: 'Get JSON Web Key Set (JWKS)',
    description: 'Returns active and retained public verification keys in RFC 7517 JWKS format.',
    response: {
      status: HttpStatus.OK,
      description: 'JWKS public keys',
    },
  })
  async getJwks(): Promise<{ keys: JWK[] }> {
    return this.tokenKeyService.getJwks();
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 5 }, long: { limit: 20 } })
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Customer password login',
    description:
      'Authenticates customer username and password with a valid DPoP proof header, issues a DPoP-bound Access Token, and sets an HttpOnly SameSite=Strict Refresh Token cookie scoped to /api/v1/auth/refresh.',
    body: loginSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Login succeeded',
      message: 'Login succeeded',
      schema: authTokenResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN, HttpStatus.TOO_MANY_REQUESTS],
  })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AuthTokenResponseDto> {
    const dpopProof = await this.dpopProofService.verifyRequestProof(request);
    const result = await this.authService.loginWithPassword({
      username: body.username,
      password: body.password,
      dpopJkt: dpopProof.jkt,
      clientMeta: extractRequestClientMeta(request),
    });

    setRefreshTokenCookie(reply, this.appConfigService, result.refreshToken);
    return result.response;
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 10 }, long: { limit: 60 } })
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Rotate refresh token and issue new DPoP access token',
    description:
      'Validates the HttpOnly refresh cookie and matching DPoP proof, rotates the refresh session, and revokes the entire token family if reuse is detected.',
    response: {
      status: HttpStatus.OK,
      description: 'Session refreshed successfully',
      message: 'Session refreshed successfully',
      schema: authTokenResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.TOO_MANY_REQUESTS],
  })
  async refresh(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AuthTokenResponseDto> {
    const cookieName = this.appConfigService.get('AUTH_COOKIE_NAME');
    const rawRefreshToken = request.cookies?.[cookieName] ?? '';

    if (rawRefreshToken.trim().length === 0) {
      throw new AppException(
        'REFRESH_TOKEN_MISSING',
        HttpStatus.UNAUTHORIZED,
        'کوکی نوسازی نشست ارسال نشده است',
      );
    }

    const dpopProof = await this.dpopProofService.verifyRequestProof(request);

    try {
      const result = await this.authService.refreshSession({
        rawRefreshToken,
        dpopJkt: dpopProof.jkt,
        clientMeta: extractRequestClientMeta(request),
      });

      setRefreshTokenCookie(reply, this.appConfigService, result.refreshToken);
      return result.response;
    } catch (error) {
      clearRefreshTokenCookie(reply, this.appConfigService);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Logout current session',
    description:
      'Revokes the current session in PostgreSQL and Redis and clears the refresh cookie.',
    response: {
      status: HttpStatus.OK,
      description: 'Logged out successfully',
      message: 'Logged out successfully',
    },
    errors: [HttpStatus.UNAUTHORIZED],
  })
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    await this.authService.logout(auth, extractRequestClientMeta(request));
    clearRefreshTokenCookie(reply, this.appConfigService);
  }

  @Get('sessions')
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'List active sessions',
    description: 'Returns active authenticated sessions for the current customer.',
    response: {
      status: HttpStatus.OK,
      description: 'Active sessions list',
      message: 'Active sessions retrieved successfully',
      schema: authSessionListResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED],
  })
  async listSessions(@CurrentAuth() auth: AuthContext): Promise<AuthSessionItemResponseDto[]> {
    return this.authService.listSessions(auth);
  }

  @Delete('sessions/:sid')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Revoke a customer session by sid',
    description:
      'Revokes a specific session owned by the current customer in PostgreSQL and Redis.',
    response: {
      status: HttpStatus.OK,
      description: 'Session revoked successfully',
      message: 'Session revoked successfully',
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.NOT_FOUND],
  })
  async revokeSession(
    @CurrentAuth() auth: AuthContext,
    @Param('sid', new ParseUUIDPipe({ version: '7' })) sid: string,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    await this.authService.revokeSession(auth, sid, extractRequestClientMeta(request));
  }
}
