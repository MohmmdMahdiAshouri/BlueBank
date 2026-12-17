import { Body, Controller, HttpCode, HttpStatus, Post, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiSecurity, ApiTags } from '@nestjs/swagger';
import type { FastifyRequest } from 'fastify';
import { ZodValidationPipe } from '../../../common/pipes/zod-validation.pipe';
import { ApiEndpoint } from '../../../docs/api-endpoint.decorator';
import { extractRequestClientMeta } from '../crypto/request-meta.util';
import { CurrentAuth } from '../decorators/current-auth.decorator';
import type { AuthContext } from '../interfaces/auth-context.interface';
import {
  type StepUpTokenResponseDto,
  stepUpTokenResponseSchema,
  type WebAuthnChallengeOptionsResponseDto,
  webAuthnChallengeOptionsResponseSchema,
} from '../schemas/auth-response.schema';
import {
  type StepUpChallengeDto,
  stepUpChallengeSchema,
  type StepUpVerifyDto,
  stepUpVerifySchema,
} from '../schemas/step-up.schema';
import { AuthSecurityService } from '../services/auth-security.service';

@ApiTags('Step-Up Authentication')
@Controller('auth/step-up')
export class StepUpController {
  constructor(private readonly authSecurityService: AuthSecurityService) {}

  @Post('challenge')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Initiate Step-Up authentication challenge with Dynamic Linking',
    description:
      'Hashes action + canonical(payloadSummary) with SHA-256 and generates a WebAuthn challenge bound to the current session and transaction summary.',
    body: stepUpChallengeSchema,
    response: {
      status: HttpStatus.OK,
      description: 'Step-Up WebAuthn challenge created',
      message: 'Step-Up challenge created successfully',
      schema: webAuthnChallengeOptionsResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN, HttpStatus.UNPROCESSABLE_ENTITY],
  })
  async challenge(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(stepUpChallengeSchema)) body: StepUpChallengeDto,
    @Req() request: FastifyRequest,
  ): Promise<WebAuthnChallengeOptionsResponseDto> {
    const result = await this.authSecurityService.createStepUpChallenge({
      auth,
      action: body.action,
      payloadSummary: body.payloadSummary,
      clientMeta: extractRequestClientMeta(request),
    });

    return {
      challengeId: result.challengeId,
      options: result.options as unknown as Record<string, unknown>,
    };
  }

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('DPoPAuth')
  @ApiSecurity('DPoPProof')
  @ApiEndpoint({
    summary: 'Verify Step-Up WebAuthn assertion and issue single-use Step-Up Token',
    description:
      'Verifies device biometric signature and issues a single-use 60s Step-Up Token bound to user, session, payloadHash, and elevated scopes.',
    body: stepUpVerifySchema,
    response: {
      status: HttpStatus.OK,
      description: 'Step-Up verification succeeded',
      message: 'Step-Up verification succeeded',
      schema: stepUpTokenResponseSchema,
    },
    errors: [HttpStatus.UNAUTHORIZED, HttpStatus.FORBIDDEN],
  })
  async verify(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(stepUpVerifySchema)) body: StepUpVerifyDto,
    @Req() request: FastifyRequest,
  ): Promise<StepUpTokenResponseDto> {
    return this.authSecurityService.verifyStepUpChallenge({
      auth,
      challengeId: body.challengeId,
      response: body.response,
      clientMeta: extractRequestClientMeta(request),
    });
  }
}
