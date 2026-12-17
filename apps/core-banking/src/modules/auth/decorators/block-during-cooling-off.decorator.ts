import { SetMetadata } from '@nestjs/common';

export const AUTH_BLOCK_COOLING_OFF_KEY = 'AUTH:BLOCK_DURING_COOLING_OFF';

export const BlockDuringCoolingOff = () => SetMetadata(AUTH_BLOCK_COOLING_OFF_KEY, true);
