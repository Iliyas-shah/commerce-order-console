export class AppError extends Error {
  constructor(
    readonly code: string,
    readonly httpStatus: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const validationError = (message: string, details?: unknown) =>
  new AppError('VALIDATION_ERROR', 400, message, details);

export const notFound = (message: string) => new AppError('NOT_FOUND', 404, message);

export const invalidTransition = (message: string) =>
  new AppError('INVALID_TRANSITION', 409, message);

export const insufficientStock = (message: string, details?: unknown) =>
  new AppError('INSUFFICIENT_STOCK', 409, message, details);