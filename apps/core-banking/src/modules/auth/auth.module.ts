import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { SMS_PROVIDER_TOKEN } from './auth.constants';
import { AuthController } from './controllers/auth.controller';
import { PasskeyController } from './controllers/passkey.controller';
import { RecoveryController } from './controllers/recovery.controller';
import { StepUpController } from './controllers/step-up.controller';
import { AuthCredential } from './entities/auth-credential.entity';
import { AuthSession } from './entities/auth-session.entity';
import { SecurityAuditLog } from './entities/security-audit-log.entity';
import { WebAuthnCredential } from './entities/webauthn-credential.entity';
import { CoolingOffGuard } from './guards/cooling-off.guard';
import { DpopAuthGuard } from './guards/dpop-auth.guard';
import { ScopesGuard } from './guards/scopes.guard';
import { StepUpGuard } from './guards/step-up.guard';
import { ConsoleSmsProvider } from './providers/console-sms.provider';
import { AuthProvisioningService } from './services/auth-provisioning.service';
import { AuthRecoveryService } from './services/auth-recovery.service';
import { AuthSecurityService } from './services/auth-security.service';
import { AuthSessionService } from './services/auth-session.service';
import { AuthService } from './services/auth.service';
import { DpopProofService } from './services/dpop-proof.service';
import { PasskeyService } from './services/passkey.service';
import { SecurityAuditService } from './services/security-audit.service';
import { TokenKeyService } from './services/token-key.service';

@Module({
  imports: [
    UsersModule,
    MikroOrmModule.forFeature([AuthCredential, WebAuthnCredential, AuthSession, SecurityAuditLog]),
  ],
  controllers: [AuthController, PasskeyController, StepUpController, RecoveryController],
  providers: [
    TokenKeyService,
    DpopProofService,
    SecurityAuditService,
    AuthSessionService,
    AuthSecurityService,
    AuthProvisioningService,
    AuthService,
    PasskeyService,
    AuthRecoveryService,
    ConsoleSmsProvider,
    {
      provide: SMS_PROVIDER_TOKEN,
      useExisting: ConsoleSmsProvider,
    },
    DpopAuthGuard,
    CoolingOffGuard,
    StepUpGuard,
    ScopesGuard,
  ],
  exports: [
    TokenKeyService,
    DpopProofService,
    AuthSessionService,
    AuthSecurityService,
    AuthProvisioningService,
    DpopAuthGuard,
    CoolingOffGuard,
    StepUpGuard,
    ScopesGuard,
  ],
})
export class AuthModule {}
