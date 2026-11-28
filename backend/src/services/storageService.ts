import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';

export interface StorageService {
  writeFile(key: string, buffer: Buffer): Promise<string>;
  readStream(key: string): Readable;
  exists(key: string): boolean;
}

class LocalDiskStorage implements StorageService {
  private baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = baseDir;
  }

  private resolveSafePath(key: string): string {
    const normalized = key.replace(/^[/\\]+/, '').replace(/\.\./g, '');
    return path.join(this.baseDir, normalized);
  }

  async writeFile(key: string, buffer: Buffer): Promise<string> {
    const filePath = this.resolveSafePath(key);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    try {
      await new Promise<void>((resolve, reject) => {
        const stream = fs.createWriteStream(filePath);
        stream.on('finish', resolve);
        stream.on('error', reject);
        stream.end(buffer);
      });
      return `/${key.replace(/^[/\\]+/, '').replace(/\\/g, '/')}`;
    } catch (error) {
      if (fs.existsSync(filePath)) {
        try {
          fs.unlinkSync(filePath);
        } catch {
          // Best-effort cleanup of partial file
        }
      }
      throw error;
    }
  }

  exists(key: string): boolean {
    const filePath = this.resolveSafePath(key);
    return fs.existsSync(filePath);
  }

  readStream(key: string): Readable {
    const filePath = this.resolveSafePath(key);
    return fs.createReadStream(filePath);
  }
}

/**
 * S3-compatible storage stub for ephemeral-disk hosts (e.g., Render).
 * Configure STORAGE_DRIVER=s3 and S3_* environment variables when wiring an S3 SDK client.
 */
class S3StorageStub implements StorageService {
  private notConfigured(): never {
    throw new Error(
      'STORAGE_DRIVER=s3 is not yet connected to an S3 SDK client. Set STORAGE_DRIVER=local or wire @aws-sdk/client-s3.'
    );
  }

  async writeFile(_key: string, _buffer: Buffer): Promise<string> {
    this.notConfigured();
  }

  exists(_key: string): boolean {
    this.notConfigured();
  }

  readStream(_key: string): Readable {
    this.notConfigured();
  }
}

const publicDir = path.join(__dirname, '..', '..', 'public');
const localDiskStorage = new LocalDiskStorage(publicDir);
const s3StorageStub = new S3StorageStub();

export const getStorageService = (): StorageService => {
  const driver = (process.env.STORAGE_DRIVER || 'local').toLowerCase();
  if (driver === 's3') {
    return s3StorageStub;
  }
  return localDiskStorage;
};
