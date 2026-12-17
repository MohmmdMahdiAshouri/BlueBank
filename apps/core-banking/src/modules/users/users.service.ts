import { EntityManager } from '@mikro-orm/postgresql';
import { Injectable } from '@nestjs/common';
import { User } from './entities/user.entity';

@Injectable()
export class UsersService {
  constructor(private readonly em: EntityManager) {}

  findByPublicId(publicId: string, em: EntityManager = this.em): Promise<User | null> {
    return em.findOne(User, { publicId });
  }

  findByPhoneNumber(phoneNumber: string, em: EntityManager = this.em): Promise<User | null> {
    return em.findOne(User, { phoneNumber });
  }

  findByNationalCode(nationalCode: string, em: EntityManager = this.em): Promise<User | null> {
    return em.findOne(User, { nationalCode });
  }
}
