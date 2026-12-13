import { SetMetadata } from '@nestjs/common';
import { STEP_UP_ACTIONS, type StepUpActionName } from '../auth.constants';

export const AUTH_STEP_UP_METADATA_KEY = 'AUTH:STEP_UP_REQUIREMENT';

export interface StepUpRequirementMetadata {
  action: string;
  bindFields?: readonly string[];
  grantedScopes: readonly string[];
}

export interface RequireStepUpOptions {
  bindFields?: readonly string[];
  grantedScopes?: readonly string[];
}

export function RequireStepUp(
  action: StepUpActionName | (string & {}),
  options: RequireStepUpOptions = {},
): MethodDecorator {
  const registered =
    action in STEP_UP_ACTIONS ? STEP_UP_ACTIONS[action as StepUpActionName] : undefined;

  const metadata: StepUpRequirementMetadata = {
    action,
    bindFields: options.bindFields ?? registered?.bindFields,
    grantedScopes: options.grantedScopes ?? registered?.grantedScopes ?? [],
  };

  return SetMetadata(AUTH_STEP_UP_METADATA_KEY, metadata);
}
