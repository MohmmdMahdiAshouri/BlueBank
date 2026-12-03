import { SetMetadata } from '@nestjs/common';

export const DEFAULT_SUCCESS_MESSAGE = 'Request completed successfully';
export const BYPASS_RESULT_METADATA = 'bluebank:bypassResult';
export const RESULT_MESSAGE_METADATA = 'bluebank:resultMessage';

export const BypassResult = (): MethodDecorator => SetMetadata(BYPASS_RESULT_METADATA, true);

export const ResultMessage = (message: string): MethodDecorator =>
  SetMetadata(RESULT_MESSAGE_METADATA, message);
