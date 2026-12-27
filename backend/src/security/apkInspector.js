import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const SUSPICIOUS_PERMISSIONS = new Set([
  'android.permission.READ_SMS',
  'android.permission.SEND_SMS',
  'android.permission.RECEIVE_SMS',
  'android.permission.CALL_PHONE',
  'android.permission.READ_CALL_LOG',
  'android.permission.PROCESS_OUTGOING_CALLS',
  'android.permission.BIND_ACCESSIBILITY_SERVICE',
  'android.permission.BIND_DEVICE_ADMIN',
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.READ_CONTACTS',
  'android.permission.RECORD_AUDIO',
  'android.permission.MANAGE_EXTERNAL_STORAGE',
  'android.permission.QUERY_ALL_PACKAGES',
]);

/**
 * Pure Node.js ZIP Central Directory reader for validating APK/AAB archive structure
 * and extracting entry names without relying on external unzip binaries.
 */
export function inspectZipEntries(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size < 22) {
    return { valid: false, reason: 'File is too small to be a valid ZIP/APK/AAB archive', entries: [] };
  }
  const fd = fs.openSync(filePath, 'r');
  try {
    // Check ZIP local file header magic (PK\x03\x04)
    const head = Buffer.alloc(4);
    fs.readSync(fd, head, 0, 4, 0);
    if (head[0] !== 0x50 || head[1] !== 0x4b || head[2] !== 0x03 || head[3] !== 0x04) {
      return { valid: false, reason: 'Invalid archive header: expected ZIP/APK magic bytes', entries: [] };
    }

    // Locate End of Central Directory (EOCD) record within last 65557 bytes
    const tailLen = Math.min(stat.size, 65557);
    const tailStart = stat.size - tailLen;
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, tailStart);

    let eocdOffset = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (
        tail[i] === 0x50 &&
        tail[i + 1] === 0x4b &&
        tail[i + 2] === 0x05 &&
        tail[i + 3] === 0x06
      ) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      return { valid: false, reason: 'Corrupted archive: ZIP End of Central Directory record missing', entries: [] };
    }

    const totalEntries = tail.readUInt16LE(eocdOffset + 10);
    const cdSize = tail.readUInt32LE(eocdOffset + 12);
    const cdOffset = tail.readUInt32LE(eocdOffset + 16);

    if (cdOffset + cdSize > stat.size) {
      return { valid: false, reason: 'Corrupted archive: Central Directory extends past EOF', entries: [] };
    }

    const cdBuf = Buffer.alloc(cdSize);
    fs.readSync(fd, cdBuf, 0, cdSize, cdOffset);

    const entries = [];
    let pos = 0;
    for (let i = 0; i < totalEntries && pos + 46 <= cdBuf.length; i++) {
      if (cdBuf.readUInt32LE(pos) !== 0x02014b50) break;
      const nameLen = cdBuf.readUInt16LE(pos + 28);
      const extraLen = cdBuf.readUInt16LE(pos + 30);
      const commentLen = cdBuf.readUInt16LE(pos + 32);
      const nameStart = pos + 46;
      const nameEnd = nameStart + nameLen;
      if (nameEnd > cdBuf.length) break;
      entries.push(cdBuf.toString('utf8', nameStart, nameEnd));
      pos = nameEnd + extraLen + commentLen;
    }

    return { valid: entries.length > 0, entries, totalEntries };
  } finally {
    fs.closeSync(fd);
  }
}

export async function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function parseAapt2Badging(output) {
  const pkgMatch = output.match(/package:\s+name='([^']+)'\s+versionCode='([^']*)'\s+versionName='([^']*)'/);
  const sdkMatch = output.match(/sdkVersion:'(\d+)'/);
  const targetMatch = output.match(/targetSdkVersion:'(\d+)'/);
  const labelMatch = output.match(/application-label:'([^']*)'/);
  const nativeMatch = output.match(/native-code:\s+([^\n]+)/);
  const perms = [];
  for (const m of output.matchAll(/uses-permission:\s+name='([^']+)'/g)) {
    perms.push(m[1]);
  }
  const abis = nativeMatch
    ? [...nativeMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1])
    : [];

  return {
    packageName: pkgMatch ? pkgMatch[1] : null,
    versionCode: pkgMatch && pkgMatch[2] ? Number.parseInt(pkgMatch[2], 10) : null,
    versionName: pkgMatch ? pkgMatch[3] : null,
    minAndroidSdk: sdkMatch ? Number.parseInt(sdkMatch[1], 10) : null,
    targetAndroidSdk: targetMatch ? Number.parseInt(targetMatch[1], 10) : null,
    appLabel: labelMatch ? labelMatch[1] : null,
    permissions: [...new Set(perms)],
    abis,
  };
}

async function runMalwareScan({ filePath, sha256, config }) {
  // 1. Optional VirusTotal v3 hash/report check
  if (config.virusTotalApiKey) {
    try {
      const resp = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, {
        headers: { 'x-apikey': config.virusTotalApiKey },
        signal: AbortSignal.timeout(10_000),
      });
      if (resp.ok) {
        const json = await resp.json();
        const stats = json?.data?.attributes?.last_analysis_stats || {};
        const malicious = (stats.malicious || 0) + (stats.suspicious || 0);
        return {
          scanner: 'VIRUSTOTAL_V3',
          status: malicious > 0 ? 'MALICIOUS' : 'CLEAN',
          detail: `VirusTotal stats: malicious=${stats.malicious || 0}, suspicious=${stats.suspicious || 0}, harmless=${stats.harmless || 0}`,
        };
      }
      if (resp.status === 404) {
        return {
          scanner: 'VIRUSTOTAL_V3',
          status: 'PENDING_EXTERNAL_SCAN',
          detail: 'File SHA-256 not yet indexed on VirusTotal; manual upload/scan required before release.',
        };
      }
      return {
        scanner: 'VIRUSTOTAL_V3',
        status: 'ERROR',
        detail: `VirusTotal API responded with HTTP ${resp.status}`,
      };
    } catch (err) {
      return { scanner: 'VIRUSTOTAL_V3', status: 'ERROR', detail: `VirusTotal request failed: ${err.message}` };
    }
  }

  // 2. Optional ClamAV daemon (INSTREAM protocol)
  if (config.clamAvHost) {
    return await new Promise((resolve) => {
      const socket = net.createConnection({ host: config.clamAvHost, port: config.clamAvPort || 3310 });
      socket.setTimeout(15_000);
      let reply = '';
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        const rs = fs.createReadStream(filePath, { highWaterMark: 16 * 1024 });
        rs.on('data', (chunk) => {
          const lenBuf = Buffer.alloc(4);
          lenBuf.writeUInt32BE(chunk.length, 0);
          socket.write(lenBuf);
          socket.write(chunk);
        });
        rs.on('end', () => {
          socket.write(Buffer.alloc(4, 0));
        });
      });
      socket.on('data', (d) => { reply += d.toString('utf8'); });
      socket.on('end', () => {
        const clean = reply.includes('OK') && !reply.includes('FOUND');
        resolve({
          scanner: 'CLAMAV',
          status: clean ? 'CLEAN' : reply.includes('FOUND') ? 'MALICIOUS' : 'ERROR',
          detail: reply.trim() || 'Empty ClamAV response',
        });
      });
      socket.on('error', (err) => {
        resolve({ scanner: 'CLAMAV', status: 'ERROR', detail: `ClamAV connection error: ${err.message}` });
      });
    });
  }

  // Honest result when no external malware scanner is configured — NEVER falsely claim malware-free!
  return {
    scanner: 'NONE_CONFIGURED',
    status: 'PENDING_EXTERNAL_SCAN',
    detail: 'External malware scanner is not configured (set VIRUSTOTAL_API_KEY or CLAMAV_HOST). Local structural checks alone cannot certify an APK as malware-free.',
  };
}

/**
 * Full 11-step server-side APK/AAB security inspection pipeline.
 */
export async function inspectUploadedPackage({
  filePath,
  originalFileName,
  declaredArtifactType,
  expectedPackageName,
  previousSigningCertSha256,
  maxBytes,
  config,
}) {
  const findings = [];
  const ext = path.extname(originalFileName || '').toLowerCase();
  const artifactType = (declaredArtifactType || (ext === '.aab' ? 'AAB' : 'APK')).toUpperCase();

  // 1. File type validation
  const fileTypeValid = (artifactType === 'APK' && ext === '.apk') || (artifactType === 'AAB' && ext === '.aab');
  if (!fileTypeValid) {
    findings.push({ severity: 'BLOCK', code: 'INVALID_FILE_TYPE', message: `Expected .apk or .aab matching declared type ${artifactType}, got "${ext || 'none'}"` });
  }

  // 2. File size validation
  const stat = fs.statSync(filePath);
  const fileSizeValid = stat.size > 0 && stat.size <= maxBytes;
  if (!fileSizeValid) {
    findings.push({ severity: 'BLOCK', code: 'INVALID_FILE_SIZE', message: `File size ${stat.size} bytes exceeds limit ${maxBytes} bytes or is empty` });
  }

  // 7. SHA-256 checksum calculation (always computed)
  const sha256 = await computeFileSha256(filePath);

  // 3. Archive structure validation
  const zip = inspectZipEntries(filePath);
  let structureValid = false;
  if (!zip.valid) {
    findings.push({ severity: 'BLOCK', code: 'INVALID_ZIP_STRUCTURE', message: zip.reason });
  } else if (artifactType === 'APK') {
    const hasManifest = zip.entries.includes('AndroidManifest.xml');
    const hasDex = zip.entries.some((e) => /^classes\d*\.dex$/.test(e));
    structureValid = hasManifest && hasDex;
    if (!hasManifest) findings.push({ severity: 'BLOCK', code: 'MISSING_MANIFEST', message: 'APK is missing AndroidManifest.xml' });
    if (!hasDex) findings.push({ severity: 'BLOCK', code: 'MISSING_DEX', message: 'APK contains no classes.dex bytecode' });
  } else if (artifactType === 'AAB') {
    const hasBundleConfig = zip.entries.includes('BundleConfig.pb');
    const hasBaseManifest = zip.entries.includes('base/manifest/AndroidManifest.xml');
    structureValid = hasBundleConfig && hasBaseManifest;
    if (!hasBundleConfig || !hasBaseManifest) {
      findings.push({ severity: 'BLOCK', code: 'INVALID_AAB_STRUCTURE', message: 'AAB must contain BundleConfig.pb and base/manifest/AndroidManifest.xml' });
    } else {
      findings.push({ severity: 'INFO', code: 'AAB_NOT_DIRECTLY_INSTALLABLE', message: 'AAB cannot be installed directly by Android PackageInstaller; requires signed APK split conversion before direct user download.' });
    }
  }

  let manifestValid = false;
  let packageNameExtracted = null;
  let versionNameExtracted = null;
  let versionCodeExtracted = null;
  let minAndroidSdk = null;
  let targetAndroidSdk = null;
  let extractedPermissions = [];
  let extractedAbis = [];
  let signingCertSha256 = null;
  let certMatchesPrevious = null;

  // 4, 5, 6. APK manifest + certificate extraction using real Android SDK tools (aapt2 + apksigner)
  if (artifactType === 'APK' && structureValid && config.androidBuildToolsDir) {
    const aapt2 = path.join(config.androidBuildToolsDir, 'aapt2');
    const apksigner = path.join(config.androidBuildToolsDir, 'apksigner');

    if (fs.existsSync(aapt2)) {
      try {
        const { stdout } = await execFileAsync(aapt2, ['dump', 'badging', filePath], { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 });
        const parsed = parseAapt2Badging(stdout);
        packageNameExtracted = parsed.packageName;
        versionNameExtracted = parsed.versionName;
        versionCodeExtracted = parsed.versionCode;
        minAndroidSdk = parsed.minAndroidSdk;
        targetAndroidSdk = parsed.targetAndroidSdk;
        extractedPermissions = parsed.permissions;
        extractedAbis = parsed.abis;
        manifestValid = Boolean(packageNameExtracted && versionCodeExtracted);
        if (!manifestValid) {
          findings.push({ severity: 'BLOCK', code: 'MANIFEST_PARSE_INCOMPLETE', message: 'aapt2 could not extract package name and versionCode from AndroidManifest.xml' });
        }
      } catch (err) {
        findings.push({ severity: 'BLOCK', code: 'AAPT2_REJECTED', message: `APK manifest validation failed via aapt2: ${err.stderr || err.message}`.slice(0, 400) });
      }
    } else {
      findings.push({ severity: 'WARN', code: 'AAPT2_UNAVAILABLE', message: 'Android SDK aapt2 tool not found; manifest verification requires admin tooling.' });
    }

    if (fs.existsSync(apksigner)) {
      try {
        const { stdout } = await execFileAsync(apksigner, ['verify', '--print-certs', filePath], { timeout: 15_000 });
        const certMatch = stdout.match(/SHA-256 digest:\s*([0-9a-fA-F:]+)/);
        if (certMatch) {
          signingCertSha256 = certMatch[1].replace(/:/g, '').toLowerCase();
        }
        if (!signingCertSha256) {
          findings.push({ severity: 'BLOCK', code: 'UNSIGNED_APK', message: 'APK has no verifiable signing certificate.' });
        }
      } catch (err) {
        findings.push({ severity: 'BLOCK', code: 'SIGNATURE_INVALID', message: `APK signature verification failed via apksigner: ${err.stderr || err.message}`.slice(0, 400) });
      }
    }
  } else if (artifactType === 'APK' && structureValid) {
    findings.push({ severity: 'WARN', code: 'SDK_TOOLS_MISSING', message: 'ANDROID_BUILD_TOOLS_DIR not configured; deep APK manifest/signature inspection deferred.' });
  }

  // Package name consistency check
  if (packageNameExtracted && expectedPackageName && packageNameExtracted !== expectedPackageName) {
    findings.push({
      severity: 'BLOCK',
      code: 'PACKAGE_NAME_MISMATCH',
      message: `APK package "${packageNameExtracted}" does not match app listing package "${expectedPackageName}"`,
    });
  }

  // Signing certificate continuity check across app versions
  if (previousSigningCertSha256 && signingCertSha256) {
    certMatchesPrevious = previousSigningCertSha256.toLowerCase() === signingCertSha256.toLowerCase();
    if (!certMatchesPrevious) {
      findings.push({
        severity: 'FLAG',
        code: 'SIGNING_CERT_MISMATCH',
        message: 'Signing certificate SHA-256 differs from previously published release. Android will refuse upgrade and this may indicate spoofing.',
      });
    }
  }

  // 8. Suspicious permission inspection
  const suspiciousPermissions = extractedPermissions.filter((p) => SUSPICIOUS_PERMISSIONS.has(p));
  if (suspiciousPermissions.length > 0) {
    findings.push({
      severity: 'FLAG',
      code: 'SUSPICIOUS_PERMISSIONS',
      message: `App requests ${suspiciousPermissions.length} high-risk permission(s): ${suspiciousPermissions.join(', ')}`,
    });
  }

  // 9. Malware scan hook
  const malware = await runMalwareScan({ filePath, sha256, config });
  if (malware.status === 'MALICIOUS') {
    findings.push({ severity: 'BLOCK', code: 'MALWARE_DETECTED', message: malware.detail });
  } else if (malware.status === 'PENDING_EXTERNAL_SCAN') {
    findings.push({ severity: 'WARN', code: 'EXTERNAL_SCAN_PENDING', message: malware.detail });
  } else if (malware.status === 'ERROR') {
    findings.push({ severity: 'WARN', code: 'EXTERNAL_SCAN_ERROR', message: malware.detail });
  }

  const hasBlock = findings.some((f) => f.severity === 'BLOCK');
  const hasFlag = findings.some((f) => f.severity === 'FLAG');

  let overallStatus;
  if (hasBlock) overallStatus = 'BLOCKED';
  else if (hasFlag) overallStatus = 'FLAGGED';
  else if (malware.status === 'CLEAN' && fileTypeValid && fileSizeValid && structureValid) overallStatus = 'PASSED';
  else if (malware.status === 'PENDING_EXTERNAL_SCAN') overallStatus = 'PENDING_EXTERNAL_SCAN';
  else overallStatus = 'LOCAL_CHECKS_PASSED';

  return {
    artifactType,
    isDirectlyInstallable: artifactType === 'APK',
    fileSizeBytes: stat.size,
    fileTypeValid,
    fileSizeValid,
    structureValid,
    manifestValid,
    packageNameExtracted,
    versionNameExtracted,
    versionCodeExtracted,
    minAndroidSdk,
    targetAndroidSdk,
    extractedPermissions,
    extractedAbis,
    signingCertSha256,
    certMatchesPrevious,
    sha256,
    suspiciousPermissions,
    malwareScanner: malware.scanner,
    malwareStatus: malware.status,
    overallStatus,
    findings,
  };
}
