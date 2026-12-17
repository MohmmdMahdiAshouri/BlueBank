import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { RateLimit } from '../../../common/throttler/rate-limit.decorator';
import { AppConfigService } from '../../../config/app-config.service';
import { ApiEndpoint } from '../../../docs/api-endpoint.decorator';
import { AUTH_ELEVATED_SCOPES } from '../auth.constants';
import { setRefreshTokenCookie } from '../crypto/refresh-cookie.util';
import { extractRequestClientMeta } from '../crypto/request-meta.util';
import { CurrentAuth } from '../decorators/current-auth.decorator';
import { Public } from '../decorators/public.decorator';
import { RequireScopes } from '../decorators/require-scopes.decorator';
import { RequireStepUp } from '../decorators/require-step-up.decorator';
import type { AuthContext } from '../interfaces/auth-context.interface';
import {
  type AuthTokenResponseDto,
  authTokenResponseSchema,
  type PasskeyItemResponseDto,
  passkeyItemResponseSchema,
  passkeyListResponseSchema,
  type WebAuthnChallengeOptionsResponseDto,
  webAuthnChallengeOptionsResponseSchema,
} from '../schemas/auth-response.schema';
import {
  type PasskeyLoginOptionsDto,
  passkeyLoginOptionsSchema,
  type PasskeyLoginVerifyDto,
  passkeyLoginVerifySchema,
  type PasskeyRegisterVerifyDto,
  passkeyRegisterVerifySchema,
} from '../schemas/passkey.schema';
import { DpopProofService } from '../services/dpop-proof.service';
import { PasskeyService } from '../services/passkey.service';

@ApiTags('Passkeys')
@Controller('auth/passkeys')
export class PasskeyController {
  constructor(
    private readonly passkeyService: PasskeyService,
    private readonly dpopProofService: DpopProofService,
    private readonly appConfigService: AppConfigService,
  ) {}

  @Post('register/options')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Generate WebAuthn passkey registration options',
    description:
      'Creates a WebAuthn registration challenge enforcing userVerification=required for the authenticated customer.',
    response: {
      status: HttpStatus.OK,
      description: 'WebAuthn registration options generated',
      message: 'WebAuthn registration options generated successfully',
      schema: webAuthnChallengeOptionsResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN],
  })
  async registerOptions(
    @CurrentAuth() auth: AuthContext,
  ): Promise<WebAuthnChallengeOptionsResponseDto> {
    const result = await this.passkeyService.generateRegisterOptions(auth);
    return {
      challengeId: result.challengeId,
      options: result.options as unknown as Record<string, unknown>,
    };
  }

  @Post('register/verify')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Verify and store new WebAuthn passkey credential',
    description:
      'Verifies WebAuthn attestation with userVerification=required, stores credential public key and counter, and activates 24h Cooling-Off.',
    body: passkeyRegisterVerifySchema,
    response: {
      status: HttpStatus.OK,
      description: 'Passkey registered successfully',
      message: 'Passkey registered successfully',
      schema: passkeyItemResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN, HttpStatus.CONFLICT],
  })
  async registerVerify(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(passkeyRegisterVerifySchema)) body: PasskeyRegisterVerifyDto,
    @Req() request: FastifyRequest,
  ): Promise<PasskeyItemResponseDto> {
    return this.passkeyService.verifyRegister({
      auth,
      challengeId: body.challengeId,
      deviceName: body.deviceName,
      response: body.response,
      clientMeta: extractRequestClientMeta(request),
    });
  }

  @Public()
  @Post('login/options')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 10 }, long: { limit: 40 } })
  @ApiEndpoint({
    summary: 'Generate passwordless biometric login options',
    description:
      'Creates a WebAuthn authentication challenge stored in Redis (120s TTL) requiring device biometric verification.',
    body: passkeyLoginOptionsSchema,
    response: {
      status: HttpStatus.OK,
      description: 'WebAuthn authentication options generated',
      message: 'WebAuthn authentication options generated successfully',
      schema: webAuthnChallengeOptionsResponseSchema,
    },
    errors: [HttpStatus.TOO_MANY_REQUESTS],
  })
  async loginOptions(
    @Body(new ZodValidationPipe(passkeyLoginOptionsSchema)) body: PasskeyLoginOptionsDto,
  ): Promise<WebAuthnChallengeOptionsResponseDto> {
    const result = await this.passkeyService.generateLoginOptions(body.username);
    return {
      challengeId: result.challengeId,
      options: result.options as unknown as Record<string, unknown>,
    };
  }

  @Public()
  @Post('login/verify')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ scope: 'endpoint', short: { limit: 10 }, long: { limit: 30 } })
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Verify passwordless biometric login assertion',
    description:
      'Verifies WebAuthn assertion with userVerification=required and counter anti-cloning check, binds session to DPoP proof, and issues tokens.',
    body: passkeyLoginVerifySchema,
    response: {
      status: HttpStatus.OK,
      description: 'Passkey login succeeded',
      message: 'Passkey login succeeded',
      schema: authTokenResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN, HttpStatus.TOO_MANY_REQUESTS],
  })
  async loginVerify(
    @Body(new ZodValidationPipe(passkeyLoginVerifySchema)) body: PasskeyLoginVerifyDto,
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<AuthTokenResponseDto> {
    const dpopProof = await this.dpopProofService.verifyRequestProof(request);
    const result = await this.passkeyService.verifyLogin({
      challengeId: body.challengeId,
      response: body.response,
      dpopJkt: dpopProof.jkt,
      clientMeta: extractRequestClientMeta(request),
    });

    setRefreshTokenCookie(reply, this.appConfigService, result.refreshToken);
    return result.response;
  }

  @Get()
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'List registered passkeys',
    description: 'Returns active WebAuthn passkeys registered for the current customer.',
    response: {
      status: HttpStatus.OK,
      description: 'Registered passkeys list',
      message: 'Passkeys retrieved successfully',
      schema: passkeyListResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED],
  })
  async listPasskeys(@CurrentAuth() auth: AuthContext): Promise<PasskeyItemResponseDto[]> {
    return this.passkeyService.listPasskeys(auth);
  }

  @Delete(':credentialId')
  @HttpCode(HttpStatus.OK)
  @RequireStepUp('PASSKEY_REVOKE')
  @RequireScopes(AUTH_ELEVATED_SCOPES.SECURITY_MANAGE)
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiSecurity('StepUpToken')
  @ApiEndpoint({
    summary: 'Revoke a registered passkey',
    description:
      'Revokes a passkey owned by the current customer. Requires Step-Up verification with Dynamic Linking.',
    response: {
      status: HttpStatus.OK,
      description: 'Passkey revoked successfully',
      message: 'Passkey revoked successfully',
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN, HttpStatus.NOT_FOUND],
  })
  async revokePasskey(
    @CurrentAuth() auth: AuthContext,
    @Param('credentialId') credentialId: string,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    await this.passkeyService.revokePasskey(auth, credentialId, extractRequestClientMeta(request));
  }
}
