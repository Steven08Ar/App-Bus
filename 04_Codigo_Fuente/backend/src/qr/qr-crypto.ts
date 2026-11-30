import * as crypto from 'node:crypto';

/** Prefijo y versión del formato del QR (API.md §8). */
export const QR_TOKEN_PREFIX = 'ab1';
export const QR_PAYLOAD_VERSION = 1;
/** Límite de vida que un verificador acepta entre iat y exp, aunque el emisor cambie su TTL. */
export const QR_MAX_LIFETIME_SECONDS = 120;
const KID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const B64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface QrPayload {
  v: number;
  kid: string;
  sub: string;
  jti: string;
  iat: number;
  exp: number;
}

// ---------------------------------------------------------------------------
// Pares de claves Ed25519
// ---------------------------------------------------------------------------

export interface GeneratedQrKeyPair {
  publicKeyPem: string;
  publicKeyRawB64Url: string;
  privateKeyPkcs8Der: Buffer;
}

export function generateQrKeyPair(): GeneratedQrKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    publicKeyRawB64Url: rawPublicKeyB64Url(publicKey),
    privateKeyPkcs8Der: privateKey.export({ type: 'pkcs8', format: 'der' }),
  };
}

/** Clave pública cruda de 32 bytes en base64url (campo "x" del JWK de Ed25519). */
export function rawPublicKeyB64Url(publicKey: crypto.KeyObject): string {
  const jwk = publicKey.export({ format: 'jwk' });
  if (typeof jwk.x !== 'string') {
    throw new Error('No se pudo extraer la clave pública Ed25519');
  }
  return jwk.x;
}

export function publicKeyFromPem(pem: string): crypto.KeyObject {
  return crypto.createPublicKey({ key: pem, format: 'pem' });
}

/** kid único, por ejemplo k-20261130-3fa2c1 (máx. 32 caracteres, [A-Za-z0-9_-]). */
export function generateKid(now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10).replaceAll('-', '');
  return `k-${day}-${crypto.randomBytes(3).toString('hex')}`;
}

// ---------------------------------------------------------------------------
// Cifrado de la clave privada (AES-256-GCM)
// ---------------------------------------------------------------------------

const ENCRYPTION_FORMAT = 'v1';
const HKDF_INFO = Buffer.from('appbus/qr-signing-key/v1', 'utf8');

function deriveEncryptionKey(secret: string): Buffer {
  // HKDF-SHA256 sobre el secreto maestro: una clave de 256 bits dedicada a este uso.
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.alloc(0),
      HKDF_INFO,
      32,
    ),
  );
}

/**
 * Cifra la clave privada PKCS#8 con AES-256-GCM. El kid va como dato
 * autenticado (AAD): un texto cifrado no se puede mover a otra fila.
 * Formato: v1.<iv>.<tag>.<cifrado>, cada parte en base64url.
 */
export function encryptPrivateKey(
  privateKeyPkcs8Der: Buffer,
  secret: string,
  kid: string,
): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(
    'aes-256-gcm',
    deriveEncryptionKey(secret),
    iv,
  );
  cipher.setAAD(Buffer.from(kid, 'utf8'));
  const ciphertext = Buffer.concat([
    cipher.update(privateKeyPkcs8Der),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    ENCRYPTION_FORMAT,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

export function decryptPrivateKey(
  encrypted: string,
  secret: string,
  kid: string,
): crypto.KeyObject {
  const parts = encrypted.split('.');
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_FORMAT) {
    throw new Error('Formato de clave privada cifrada no reconocido');
  }
  const [, ivB64, tagB64, dataB64] = parts as [string, string, string, string];
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    deriveEncryptionKey(secret),
    Buffer.from(ivB64, 'base64url'),
  );
  decipher.setAAD(Buffer.from(kid, 'utf8'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const der = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
}

// ---------------------------------------------------------------------------
// Firma del token ab1.<payload>.<firma>
// ---------------------------------------------------------------------------

export function signQrToken(
  payload: QrPayload,
  privateKey: crypto.KeyObject,
): string {
  // JSON compacto con el orden exacto del contrato.
  const json = JSON.stringify({
    v: payload.v,
    kid: payload.kid,
    sub: payload.sub,
    jti: payload.jti,
    iat: payload.iat,
    exp: payload.exp,
  });
  const signingInput = `${QR_TOKEN_PREFIX}.${Buffer.from(json, 'utf8').toString('base64url')}`;
  // En Ed25519 el algoritmo de resumen debe ser null (API.md §8.3).
  const signature = crypto.sign(
    null,
    Buffer.from(signingInput, 'ascii'),
    privateKey,
  );
  return `${signingInput}.${signature.toString('base64url')}`;
}

// ---------------------------------------------------------------------------
// Verificación (reutilizable por el módulo de abordajes y como referencia para
// las apps del perfil Bus)
// ---------------------------------------------------------------------------

export interface QrVerificationKey {
  kid: string;
  publicKey: crypto.KeyObject;
  status: 'ACTIVE' | 'VERIFY_ONLY' | 'REVOKED';
  verifyUntil: Date | null;
}

export type QrRejectionReason =
  | 'MALFORMED'
  | 'INVALID_PAYLOAD'
  | 'UNKNOWN_KID'
  | 'KEY_REVOKED'
  | 'KEY_NO_LONGER_VALID'
  | 'BAD_SIGNATURE'
  | 'NOT_YET_VALID'
  | 'EXPIRED';

/** Estado de abordaje del contrato (API.md §5.7) al que corresponde cada rechazo. */
export const QR_REJECTION_TO_BOARDING_STATUS: Record<
  QrRejectionReason,
  'REJECTED_SIGNATURE' | 'REJECTED_EXPIRED'
> = {
  MALFORMED: 'REJECTED_SIGNATURE',
  INVALID_PAYLOAD: 'REJECTED_SIGNATURE',
  UNKNOWN_KID: 'REJECTED_SIGNATURE',
  KEY_REVOKED: 'REJECTED_SIGNATURE',
  KEY_NO_LONGER_VALID: 'REJECTED_SIGNATURE',
  BAD_SIGNATURE: 'REJECTED_SIGNATURE',
  NOT_YET_VALID: 'REJECTED_EXPIRED',
  EXPIRED: 'REJECTED_EXPIRED',
};

export type QrVerificationResult =
  | { valid: true; payload: QrPayload }
  | {
      valid: false;
      reason: QrRejectionReason;
      boardingStatus: 'REJECTED_SIGNATURE' | 'REJECTED_EXPIRED';
    };

export interface QrVerifierOptions {
  /** Tolerancia de reloj en segundos (QR_CLOCK_SKEW_SECONDS). */
  clockSkewSeconds: number;
}

/**
 * Verifica un código ab1 en un instante dado (por ejemplo, el scannedAt de un
 * escaneo sin conexión). No hace la comprobación anti-repetición (jti) ni la de
 * un abordaje por viaje: esas dependen del estado y las hace quien llama.
 */
export class QrVerifier {
  constructor(
    private readonly findKey: (kid: string) => QrVerificationKey | undefined,
    private readonly options: QrVerifierOptions,
  ) {}

  verify(token: string, atMs: number = Date.now()): QrVerificationResult {
    if (typeof token !== 'string' || token.length > 1024) {
      return this.reject('MALFORMED');
    }
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== QR_TOKEN_PREFIX) {
      return this.reject('MALFORMED');
    }
    const [, payloadB64, signatureB64] = parts as [string, string, string];
    if (
      !B64URL_PATTERN.test(payloadB64) ||
      !B64URL_PATTERN.test(signatureB64)
    ) {
      return this.reject('MALFORMED');
    }

    const payload = this.parsePayload(payloadB64);
    if (!payload) {
      return this.reject('INVALID_PAYLOAD');
    }

    const key = this.findKey(payload.kid);
    if (!key) {
      return this.reject('UNKNOWN_KID');
    }
    if (key.status === 'REVOKED') {
      return this.reject('KEY_REVOKED');
    }
    if (
      key.status === 'VERIFY_ONLY' &&
      (key.verifyUntil === null || atMs > key.verifyUntil.getTime())
    ) {
      return this.reject('KEY_NO_LONGER_VALID');
    }

    if (!this.isSignatureValid(payloadB64, signatureB64, key.publicKey)) {
      return this.reject('BAD_SIGNATURE');
    }

    const atSeconds = atMs / 1000;
    const skew = this.options.clockSkewSeconds;
    if (atSeconds < payload.iat - skew) {
      return this.reject('NOT_YET_VALID');
    }
    if (atSeconds > payload.exp + skew) {
      return this.reject('EXPIRED');
    }

    return { valid: true, payload };
  }

  private isSignatureValid(
    payloadB64: string,
    signatureB64: string,
    publicKey: crypto.KeyObject,
  ): boolean {
    const signature = Buffer.from(signatureB64, 'base64url');
    if (signature.length !== 64) {
      return false;
    }
    try {
      // En Ed25519 el algoritmo de resumen debe ser null (API.md §8.3).
      return crypto.verify(
        null,
        Buffer.from(`${QR_TOKEN_PREFIX}.${payloadB64}`, 'ascii'),
        publicKey,
        signature,
      );
    } catch {
      return false;
    }
  }

  private parsePayload(payloadB64: string): QrPayload | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(
        Buffer.from(payloadB64, 'base64url').toString('utf8'),
      );
    } catch {
      return null;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const p = parsed as Record<string, unknown>;
    if (
      p.v !== QR_PAYLOAD_VERSION ||
      typeof p.kid !== 'string' ||
      !KID_PATTERN.test(p.kid) ||
      typeof p.sub !== 'string' ||
      !UUID_PATTERN.test(p.sub) ||
      typeof p.jti !== 'string' ||
      !UUID_PATTERN.test(p.jti) ||
      !Number.isInteger(p.iat) ||
      !Number.isInteger(p.exp)
    ) {
      return null;
    }
    const iat = p.iat as number;
    const exp = p.exp as number;
    if (exp <= iat || exp - iat > QR_MAX_LIFETIME_SECONDS) {
      return null;
    }
    return {
      v: QR_PAYLOAD_VERSION,
      kid: p.kid,
      sub: p.sub,
      jti: p.jti,
      iat,
      exp,
    };
  }

  private reject(reason: QrRejectionReason): QrVerificationResult {
    return {
      valid: false,
      reason,
      boardingStatus: QR_REJECTION_TO_BOARDING_STATUS[reason],
    };
  }
}
