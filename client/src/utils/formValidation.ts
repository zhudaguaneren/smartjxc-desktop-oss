import { message as antdMessage } from "antd";

const DEFAULT_FORM_VALIDATION_MESSAGE = "表单校验失败，请检查后重试";

type MessageApi = {
  error: (content: string) => unknown;
};

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getNonEmptyString = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() ? value : undefined;

const getFirstFieldErrorMessage = (error: unknown): string | undefined => {
  if (!isObjectRecord(error) || !Array.isArray(error.errorFields)) {
    return undefined;
  }

  for (const fieldError of error.errorFields) {
    if (!isObjectRecord(fieldError) || !Array.isArray(fieldError.errors)) {
      continue;
    }

    const message = fieldError.errors
      .map((item) => getNonEmptyString(item))
      .find((item): item is string => item !== undefined);

    if (message) {
      return message;
    }
  }

  return undefined;
};

const getErrorMessage = (error: unknown): string | undefined => {
  if (error instanceof Error) {
    return getNonEmptyString(error.message);
  }

  if (!isObjectRecord(error)) {
    return undefined;
  }

  return getNonEmptyString(error.message);
};

export const getFormValidationMessage = (
  error: unknown,
  fallbackMessage = DEFAULT_FORM_VALIDATION_MESSAGE,
): string =>
  getFirstFieldErrorMessage(error) ?? getErrorMessage(error) ?? fallbackMessage;

export const showFormValidationError = (
  error: unknown,
  fallbackMessage = DEFAULT_FORM_VALIDATION_MESSAGE,
  messageApi: MessageApi = antdMessage,
): string => {
  const errorMessage = getFormValidationMessage(error, fallbackMessage);
  messageApi.error(errorMessage);
  return errorMessage;
};
