import { MikroOrmModule } from '@mikro-orm/nestjs';
import { Module } from '@nestjs/common';
import { Role } from './entities/role.entity';
import { User } from './entities/user.entity';

@Module({
  imports: [MikroOrmModule.forFeature([User, Role])],
})
export class AuthModule {}
