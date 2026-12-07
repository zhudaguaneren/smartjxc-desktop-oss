export type RequestError = Error & {
  errorFields?: unknown[];
};

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getNestedRecord = (
  value: unknown,
  key: string,
): Record<string, unknown> | null => {
  if (!isObjectRecord(value)) {
    return null;
  }

  const nestedValue = value[key];
  return isObjectRecord(nestedValue) ? nestedValue : null;
};

const getStringValue = (value: unknown, key: string): string | undefined => {
  if (!isObjectRecord(value)) {
    return undefined;
  }

  const fieldValue = value[key];
  return typeof fieldValue === "string" && fieldValue.trim()
    ? fieldValue
    : undefined;
};

const getErrorFields = (error: unknown): unknown[] | undefined => {
  if (!isObjectRecord(error)) {
    return undefined;
  }

  if (Array.isArray(error.errorFields)) {
    return error.errorFields;
  }

  const responseData = getNestedRecord(getNestedRecord(error, "response"), "data");
  return Array.isArray(responseData?.errorFields)
    ? responseData.errorFields
    : undefined;
};

export const getRequestErrorMessage = (
  error: unknown,
  fallbackMessage: string,
): string => {
  const responseData = getNestedRecord(getNestedRecord(error, "response"), "data");

  return (
    getStringValue(responseData, "message") ??
    getStringValue(error, "message") ??
    fallbackMessage
  );
};

export const hasRequestErrorFields = (error: unknown): boolean =>
  Array.isArray(getErrorFields(error));

export const toRequestError = (
  error: unknown,
  fallbackMessage: string,
): RequestError => {
  const message = getRequestErrorMessage(error, fallbackMessage);
  const errorFields = getErrorFields(error);

  if (error instanceof Error) {
    const requestError = error as RequestError;
    requestError.message = message;
    if (errorFields) {
      requestError.errorFields = errorFields;
    }
    return requestError;
  }

  const requestError = new Error(message) as RequestError;
  if (errorFields) {
    requestError.errorFields = errorFields;
  }
  return requestError;
};
