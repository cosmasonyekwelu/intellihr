import { Response } from 'express';

export const handleControllerError = (res: Response, error: any, fallbackMessage: string) => {
  if (error?.name === 'CastError') {
    return res.status(400).json({ message: 'Invalid identifier format' });
  }
  if (error?.name === 'ValidationError') {
    return res.status(400).json({ message: error.message || 'Validation failed' });
  }

  const body: Record<string, any> = { message: fallbackMessage };
  if (process.env.NODE_ENV !== 'production' && error?.message) {
    body.error = error.message;
  }
  return res.status(500).json(body);
};
