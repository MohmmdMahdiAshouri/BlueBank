import { Inject } from '@nestjs/common';

export const S3_CLIENT = Symbol('S3_CLIENT');

export const InjectS3Client = (): ParameterDecorator => Inject(S3_CLIENT);
