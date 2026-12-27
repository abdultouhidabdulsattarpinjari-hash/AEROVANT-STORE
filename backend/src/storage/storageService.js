import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

export class StorageService {
  constructor(rootDir) {
    this.rootDir = path.resolve(rootDir);
    fs.mkdirSync(path.join(this.rootDir, 'packages'), { recursive: true });
    fs.mkdirSync(path.join(this.rootDir, 'assets'), { recursive: true });
    fs.mkdirSync(path.join(this.rootDir, 'tmp'), { recursive: true });
  }

  resolveSafe(storageKey) {
    if (!storageKey || typeof storageKey !== 'string' || storageKey.includes('..') || path.isAbsolute(storageKey)) {
      throw new Error('Invalid storage key');
    }
    const resolved = path.resolve(this.rootDir, storageKey);
    if (!resolved.startsWith(this.rootDir + path.sep)) {
      throw new Error('Storage path traversal blocked');
    }
    return resolved;
  }

  async saveTempFile(readableStream) {
    const tmpName = `${crypto.randomUUID()}.upload`;
    const tmpPath = path.join(this.rootDir, 'tmp', tmpName);
    const hash = crypto.createHash('sha256');
    let bytes = 0;

    const writeStream = fs.createWriteStream(tmpPath, { mode: 0o600 });
    readableStream.on('data', (chunk) => {
      bytes += chunk.length;
      hash.update(chunk);
    });

    await pipeline(readableStream, writeStream);
    return { tmpPath, bytes, sha256: hash.digest('hex') };
  }

  moveTempToVault(tmpPath, bucket, ext) {
    const safeBucket = bucket === 'assets' ? 'assets' : 'packages';
    const safeExt = String(ext || '').replace(/[^a-zA-Z0-9.]/g, '').toLowerCase() || '.bin';
    const storageKey = path.join(safeBucket, `${crypto.randomUUID()}${safeExt}`);
    const destPath = this.resolveSafe(storageKey);
    fs.renameSync(tmpPath, destPath);
    fs.chmodSync(destPath, 0o600);
    return { storageKey, absolutePath: destPath };
  }

  saveBuffer(buffer, bucket, ext) {
    const safeBucket = bucket === 'assets' ? 'assets' : 'packages';
    const safeExt = String(ext || '').replace(/[^a-zA-Z0-9.]/g, '').toLowerCase() || '.bin';
    const storageKey = path.join(safeBucket, `${crypto.randomUUID()}${safeExt}`);
    const destPath = this.resolveSafe(storageKey);
    fs.writeFileSync(destPath, buffer, { mode: 0o600 });
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    return { storageKey, absolutePath: destPath, bytes: buffer.length, sha256 };
  }

  remove(storageKey) {
    try {
      const p = this.resolveSafe(storageKey);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore missing file during cleanup
    }
  }

  removeTemp(tmpPath) {
    try {
      if (tmpPath && fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup failure
    }
  }

  stat(storageKey) {
    const p = this.resolveSafe(storageKey);
    return fs.statSync(p);
  }

  createReadStream(storageKey, options = {}) {
    const p = this.resolveSafe(storageKey);
    return fs.createReadStream(p, options);
  }

  calculateDiskUsageBytes() {
    let total = 0;
    const walk = (dir) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile()) total += fs.statSync(full).size;
      }
    };
    walk(this.rootDir);
    return total;
  }
}
