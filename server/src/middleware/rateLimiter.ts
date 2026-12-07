import rateLimit from 'express-rate-limit';
import { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/errors';

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1500, // max 1500 requests per 15 minutes per IP
  handler: (req: Request, res: Response, next: NextFunction) => {
    next(new ApiError(429, 'Too many requests, please try again after 15 minutes'));
  },
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
});

export const loginLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 10, // max 10 login attempts per 5 minutes per IP
  handler: (req: Request, res: Response, next: NextFunction) => {
    next(
      new ApiError(429, 'Too many login attempts from this IP, please try again after 5 minutes'),
    );
  },
  standardHeaders: true,
  legacyHeaders: false,
});
