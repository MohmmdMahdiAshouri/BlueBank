import type { components, operations, paths } from './generated/openapi.js';

export type { components, operations, paths };

export type ApiErrorCode = components['schemas']['ApiErrorCode'];
export type ApiErrorResponse = components['schemas']['ApiErrorResponse'];
export type ValidationErrorResponse = components['schemas']['ValidationErrorResponse'];
export type ValidationErrorDetail = ValidationErrorResponse['error']['details'][number];

export type HealthResponse =
  operations['HealthController_check']['responses'][200]['content']['application/json']['data'];

export type EnrollmentState = components['schemas']['EnrollmentState'];
export type EnrollmentStatus = EnrollmentState['status'];
export type EnrollmentStep = EnrollmentState['currentStep'];
export type EnrollmentOccupationList = components['schemas']['EnrollmentOccupationList'];
export type Occupation = EnrollmentOccupationList[number];

export type EnrollmentChallengeRequest =
  operations['EnrollmentsController_challenge_v1']['requestBody']['content']['application/json'];
export type EnrollmentVerifyRequest =
  operations['EnrollmentsController_verify_v1']['requestBody']['content']['application/json'];
export type EnrollmentNationalCodeRequest =
  operations['EnrollmentsController_setNationalCode_v1']['requestBody']['content']['application/json'];
export type EnrollmentFullNameRequest =
  operations['EnrollmentsController_setFullName_v1']['requestBody']['content']['application/json'];
export type EnrollmentBirthDateRequest =
  operations['EnrollmentsController_setBirthDate_v1']['requestBody']['content']['application/json'];
export type EnrollmentReferralCodeRequest =
  operations['EnrollmentsController_setReferralCode_v1']['requestBody']['content']['application/json'];
export type EnrollmentUsernameRequest =
  operations['EnrollmentsController_setUsername_v1']['requestBody']['content']['application/json'];
export type EnrollmentPasswordRequest =
  operations['EnrollmentsController_setPassword_v1']['requestBody']['content']['application/json'];
export type EnrollmentOccupationRequest =
  operations['EnrollmentsController_setOccupation_v1']['requestBody']['content']['application/json'];
