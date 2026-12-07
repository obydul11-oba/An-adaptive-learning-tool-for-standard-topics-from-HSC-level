export type ErrorDetails = Record<string, unknown> | unknown[] | undefined;

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: ErrorDetails;
  public readonly isOperational: boolean;

  constructor(
    code: string,
    statusCode: number,
    message: string,
    details?: ErrorDetails,
    isOperational = true
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, AppError.prototype);
  }
}

export const Errors = {
  badRequest: (code: string, message: string, details?: ErrorDetails) =>
    new AppError(code, 400, message, details),
  unauthorized: (code = "UNAUTHORIZED", message = "অনুগ্রহ করে লগইন করুন।") =>
    new AppError(code, 401, message),
  forbidden: (code = "FORBIDDEN", message = "আপনার এই কাজটি করার অনুমতি নেই।") =>
    new AppError(code, 403, message),
  notFound: (code = "NOT_FOUND", message = "তথ্যটি খুঁজে পাওয়া যায়নি।") =>
    new AppError(code, 404, message),
  conflict: (code: string, message: string, details?: ErrorDetails) =>
    new AppError(code, 409, message, details),
  payloadTooLarge: (code = "FILE_TOO_LARGE", message = "ফাইলটি অনুমোদিত সীমার চেয়ে বড়।") =>
    new AppError(code, 413, message),
  unsupportedMedia: (code = "NOT_A_PDF", message = "শুধুমাত্র বৈধ PDF ফাইল আপলোড করা যাবে।") =>
    new AppError(code, 415, message),
  unprocessable: (code: string, message: string, details?: ErrorDetails) =>
    new AppError(code, 422, message, details),
  tooManyRequests: (code = "RATE_LIMIT_EXCEEDED", message = "অনেক বেশি অনুরোধ পাঠানো হয়েছে, কিছুক্ষণ পর আবার চেষ্টা করুন।") =>
    new AppError(code, 429, message),
};
