import { EntityManager } from '@mikro-orm/postgresql';
import { HttpStatus, Injectable } from '@nestjs/common';
import { DUMMY_ARGON2ID_HASH, verifyPassword } from '../../../common/crypto/argon2id.crypto';
import { AppException } from '../../../common/exceptions/app.exception';
import { AppConfigService } from '../../../config/app-config.service';
import { User } from '../entities/user.entity';
import { UserStatus } from '../entities/user.enums';
import type { AuthMeResponseDto, LoginResponseDto } from '../schemas/auth.schema';
import { JwtTokenService } from './jwt-token.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly em: EntityManager,
    private readonly appConfigService: AppConfigService,
    private readonly jwtTokenService: JwtTokenService,
  ) {}

  async verifyCredentials(username: string, password: string): Promise<User> {
    const pepper = this.appConfigService.get('AUTH_PASSWORD_PEPPER');
    const user = await this.em.findOne(User, { username }, { populate: ['roles'] });

    if (!user) {
      // Run dummy Argon2id verification to keep response timing consistent across unknown users.
      await verifyPassword(password, DUMMY_ARGON2ID_HASH, pepper);
      throw new AppException(
        'INVALID_CREDENTIALS',
        HttpStatus.UNAUTHORIZED,
        'نام کاربری یا رمز عبور اشتباه است',
      );
    }

    const isPasswordValid = await verifyPassword(password, user.passwordHash, pepper);
    if (!isPasswordValid) {
      throw new AppException(
        'INVALID_CREDENTIALS',
        HttpStatus.UNAUTHORIZED,
        'نام کاربری یا رمز عبور اشتباه است',
      );
    }

    if (user.status === UserStatus.DISABLED) {
      throw new AppException(
        'USER_DISABLED',
        HttpStatus.FORBIDDEN,
        'حساب کاربری شما غیرفعال شده است',
      );
    }

    return user;
  }

  async login(username: string, password: string): Promise<LoginResponseDto> {
    const user = await this.verifyCredentials(username, password);
    user.lastLoginAt = new Date();
    await this.em.flush();

    return this.jwtTokenService.signAccessToken({
      publicId: user.publicId,
      roles: user.roles.getItems().map((role) => role.code),
    });
  }

  async getCurrentUser(publicId: string): Promise<AuthMeResponseDto> {
    const user = await this.em.findOne(User, { publicId }, { populate: ['roles'] });
    if (!user) {
      throw new AppException(
        'USER_NOT_FOUND',
        HttpStatus.NOT_FOUND,
        'حساب کاربری مورد نظر یافت نشد',
      );
    }

    return {
      publicId: user.publicId,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      roles: user.roles.getItems().map((role) => role.code),
    };
  }
}
