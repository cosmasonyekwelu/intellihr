import multer from 'multer';

export const ALLOWED_IMAGE_MIME_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp'
};

export const getNormalizedImageExtension = (mimetype: string): string =>
  ALLOWED_IMAGE_MIME_TYPES[mimetype] || '.bin';

const fileFilter = (req: any, file: any, cb: any) => {
  if (Object.prototype.hasOwnProperty.call(ALLOWED_IMAGE_MIME_TYPES, file.mimetype)) {
    cb(null, true);
  } else {
    const error: any = new Error('Only JPEG, PNG, and WebP images are allowed');
    error.status = 400;
    cb(error, false);
  }
};

export const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});
