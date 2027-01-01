import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { Role } from './entities/role.entity';
import { User } from './entities/user.entity';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { AuthService } from './services/auth.service';
import { JwtTokenService } from './services/jwt-token.service';

@Module({
  imports: [MikroOrmModule.forFeature([User, Role])],
  controllers: [AuthController],
  providers: [JwtTokenService, AuthService, JwtAuthGuard],
  exports: [JwtTokenService, JwtAuthGuard],
})
export class AuthModule {}
