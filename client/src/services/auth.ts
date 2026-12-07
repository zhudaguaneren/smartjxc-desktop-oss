import {
  parseChangePasswordPayload,
  parseChangePasswordSuccessResponse,
  parseStandaloneLoginRequestPayload,
  parseLoginSuccessResponse,
  parseLogoutSuccessResponse,
  type AuthMessageSuccessResponse,
  type ChangePasswordPayload,
  type LoginSuccessResponse,
  type StandaloneLoginRequestPayload,
} from '@shared/contracts/auth.ts';
import request from '../utils/request';

const parseContractResponse = async <T>(
  requestPromise: Promise<unknown>,
  parser: (value: unknown) => T,
): Promise<T> => parser(await requestPromise);

export const login = (data: StandaloneLoginRequestPayload): Promise<LoginSuccessResponse> => {
  const payload = parseStandaloneLoginRequestPayload(data);
  return parseContractResponse(request.post('/auth/login', payload), parseLoginSuccessResponse);
};

export const changePassword = (data: ChangePasswordPayload): Promise<AuthMessageSuccessResponse> => {
  const payload = parseChangePasswordPayload(data);
  return parseContractResponse(
    request.put('/auth/password', payload),
    parseChangePasswordSuccessResponse,
  );
};

export const logout = (): Promise<AuthMessageSuccessResponse> => {
  return parseContractResponse(request.post('/auth/logout'), parseLogoutSuccessResponse);
};
