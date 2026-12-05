import { X509Certificate } from 'node:crypto';

const certificateBlock = /-----BEGIN CERTIFICATE-----\n(?:[A-Za-z0-9+/=]+\n)+-----END CERTIFICATE-----/g;

export function databaseTlsOptions(databaseUrl, caPem) {
  if (!databaseUrl || typeof caPem !== 'string' || caPem.length > 32_768) return null;

  // Dashboard values can contain real newlines or literal backslash-n separators.
  const bundle = caPem.replaceAll('\\n', '\n').replaceAll('\r\n', '\n').trim();
  const certificates = bundle.match(certificateBlock);
  if (!certificates || bundle.replace(certificateBlock, '').trim() !== '') return null;

  try {
    if (!certificates.every(pem => new X509Certificate(pem).ca)) return null;
    return {
      ca: certificates,
      servername: new URL(databaseUrl).hostname,
      rejectUnauthorized: true
    };
  } catch {
    return null;
  }
}
