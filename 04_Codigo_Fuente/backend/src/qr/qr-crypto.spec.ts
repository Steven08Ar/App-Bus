import * as crypto from 'node:crypto';
import {
  decryptPrivateKey,
  encryptPrivateKey,
  generateKid,
  generateQrKeyPair,
  publicKeyFromPem,
  QrPayload,
  QrVerificationKey,
  QrVerifier,
  signQrToken,
} from './qr-crypto';

const SECRET = 'secreto-de-cifrado-qr-de-prueba-con-32+caracteres';
const SUB = '11111111-1111-4111-8111-111111111111';
const NOW_S = 1_800_000_000;

function makeKey(
  status: QrVerificationKey['status'] = 'ACTIVE',
  verifyUntil: Date | null = null,
) {
  const kid = generateKid(new Date(NOW_S * 1000));
  const pair = generateQrKeyPair();
  const encrypted = encryptPrivateKey(pair.privateKeyPkcs8Der, SECRET, kid);
  const privateKey = decryptPrivateKey(encrypted, SECRET, kid);
  const verificationKey: QrVerificationKey = {
    kid,
    publicKey: publicKeyFromPem(pair.publicKeyPem),
    status,
    verifyUntil,
  };
  return { kid, pair, encrypted, privateKey, verificationKey };
}

function payload(kid: string, overrides: Partial<QrPayload> = {}): QrPayload {
  return {
    v: 1,
    kid,
    sub: SUB,
    jti: crypto.randomUUID(),
    iat: NOW_S,
    exp: NOW_S + 60,
    ...overrides,
  };
}

function verifierFor(...keys: QrVerificationKey[]): QrVerifier {
  const map = new Map(keys.map((k) => [k.kid, k]));
  return new QrVerifier((kid) => map.get(kid), { clockSkewSeconds: 15 });
}

const at = (seconds: number) => seconds * 1000;

describe('QR firmado ab1', () => {
  describe('claves', () => {
    it('genera kid con el formato del contrato', () => {
      const kid = generateKid(new Date('2026-11-30T12:00:00Z'));
      expect(kid).toMatch(/^k-20261130-[0-9a-f]{6}$/);
      expect(kid.length).toBeLessThanOrEqual(32);
    });

    it('la clave pública cruda tiene 32 bytes en base64url sin relleno', () => {
      const { pair } = makeKey();
      expect(pair.publicKeyRawB64Url).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(pair.publicKeyRawB64Url, 'base64url')).toHaveLength(
        32,
      );
      expect(pair.publicKeyPem).toContain('BEGIN PUBLIC KEY');
    });

    it('cifra la clave privada con AES-256-GCM y no la deja legible', () => {
      const { pair, encrypted } = makeKey();
      expect(encrypted.startsWith('v1.')).toBe(true);
      expect(encrypted).not.toContain(
        pair.privateKeyPkcs8Der.toString('base64url'),
      );
    });

    it('no descifra con otro secreto ni si se mueve a otro kid', () => {
      const { kid, encrypted } = makeKey();
      expect(() =>
        decryptPrivateKey(encrypted, `${SECRET}-otro`, kid),
      ).toThrow();
      expect(() =>
        decryptPrivateKey(encrypted, SECRET, 'k-otro-kid'),
      ).toThrow();
    });

    it('detecta un texto cifrado manipulado', () => {
      const { kid, encrypted } = makeKey();
      const parts = encrypted.split('.');
      const data = Buffer.from(parts[3] ?? '', 'base64url');
      data[0] = (data[0] ?? 0) ^ 0xff;
      parts[3] = data.toString('base64url');
      expect(() => decryptPrivateKey(parts.join('.'), SECRET, kid)).toThrow();
    });
  });

  describe('formato del token', () => {
    it('tiene 3 partes, prefijo ab1, payload JSON compacto y firma de 64 bytes', () => {
      const { kid, privateKey } = makeKey();
      const p = payload(kid);
      const token = signQrToken(p, privateKey);
      const [prefix, payloadB64, sigB64] = token.split('.');

      expect(prefix).toBe('ab1');
      expect(token).not.toContain('=');
      const json = Buffer.from(payloadB64 ?? '', 'base64url').toString('utf8');
      expect(json).toBe(
        `{"v":1,"kid":"${kid}","sub":"${SUB}","jti":"${p.jti}","iat":${p.iat},"exp":${p.exp}}`,
      );
      expect(Buffer.from(sigB64 ?? '', 'base64url')).toHaveLength(64);
    });

    it('la firma es Ed25519 sobre "ab1.<payload>" y verifica con la clave cruda', () => {
      const { kid, privateKey, pair } = makeKey();
      const token = signQrToken(payload(kid), privateKey);
      const [prefix, payloadB64, sigB64] = token.split('.') as [
        string,
        string,
        string,
      ];
      const rawKey = crypto.createPublicKey({
        key: { kty: 'OKP', crv: 'Ed25519', x: pair.publicKeyRawB64Url },
        format: 'jwk',
      });
      expect(
        crypto.verify(
          null,
          Buffer.from(`${prefix}.${payloadB64}`, 'ascii'),
          rawKey,
          Buffer.from(sigB64, 'base64url'),
        ),
      ).toBe(true);
    });
  });

  describe('QrVerifier', () => {
    it('acepta un código válido dentro de su vida', () => {
      const { kid, privateKey, verificationKey } = makeKey();
      const p = payload(kid);
      const result = verifierFor(verificationKey).verify(
        signQrToken(p, privateKey),
        at(NOW_S + 30),
      );
      expect(result).toEqual({ valid: true, payload: p });
    });

    it('rechaza una firma alterada', () => {
      const { kid, privateKey, verificationKey } = makeKey();
      const token = signQrToken(payload(kid), privateKey);
      const [a, b, sig] = token.split('.') as [string, string, string];
      const bytes = Buffer.from(sig, 'base64url');
      bytes[10] = (bytes[10] ?? 0) ^ 0x01;
      const tampered = `${a}.${b}.${bytes.toString('base64url')}`;
      expect(
        verifierFor(verificationKey).verify(tampered, at(NOW_S)),
      ).toMatchObject({
        valid: false,
        reason: 'BAD_SIGNATURE',
        boardingStatus: 'REJECTED_SIGNATURE',
      });
    });

    it('rechaza un payload alterado (otro estudiante) aunque conserve la firma', () => {
      const { kid, privateKey, verificationKey } = makeKey();
      const token = signQrToken(payload(kid), privateKey);
      const [a, , sig] = token.split('.') as [string, string, string];
      const otro = Buffer.from(
        JSON.stringify(
          payload(kid, { sub: '22222222-2222-4222-8222-222222222222' }),
        ),
      ).toString('base64url');
      expect(
        verifierFor(verificationKey).verify(`${a}.${otro}.${sig}`, at(NOW_S)),
      ).toMatchObject({
        valid: false,
        reason: 'BAD_SIGNATURE',
      });
    });

    it('rechaza un código firmado con otra clave que dice ser la nuestra', () => {
      const legit = makeKey();
      const intruso = makeKey();
      const token = signQrToken(payload(legit.kid), intruso.privateKey);
      expect(
        verifierFor(legit.verificationKey).verify(token, at(NOW_S)),
      ).toMatchObject({
        valid: false,
        reason: 'BAD_SIGNATURE',
      });
    });

    it('rechaza un código caducado y respeta la tolerancia de reloj', () => {
      const { kid, privateKey, verificationKey } = makeKey();
      const token = signQrToken(payload(kid), privateKey);
      const verifier = verifierFor(verificationKey);
      expect(verifier.verify(token, at(NOW_S + 60 + 15)).valid).toBe(true);
      expect(verifier.verify(token, at(NOW_S + 60 + 16))).toMatchObject({
        valid: false,
        reason: 'EXPIRED',
        boardingStatus: 'REJECTED_EXPIRED',
      });
      expect(verifier.verify(token, at(NOW_S - 15)).valid).toBe(true);
      expect(verifier.verify(token, at(NOW_S - 16))).toMatchObject({
        valid: false,
        reason: 'NOT_YET_VALID',
      });
    });

    it('rechaza un kid desconocido', () => {
      const { kid, privateKey } = makeKey();
      const token = signQrToken(payload(kid), privateKey);
      expect(verifierFor().verify(token, at(NOW_S))).toMatchObject({
        valid: false,
        reason: 'UNKNOWN_KID',
      });
    });

    it('rechaza una clave revocada', () => {
      const key = makeKey('REVOKED');
      const token = signQrToken(payload(key.kid), key.privateKey);
      expect(
        verifierFor(key.verificationKey).verify(token, at(NOW_S)),
      ).toMatchObject({
        valid: false,
        reason: 'KEY_REVOKED',
      });
    });

    it('tras una rotación, la clave anterior verifica solo hasta verifyUntil', () => {
      const anterior = makeKey('VERIFY_ONLY', new Date(at(NOW_S + 3600)));
      const token = signQrToken(payload(anterior.kid), anterior.privateKey);
      const verifier = verifierFor(anterior.verificationKey);
      expect(verifier.verify(token, at(NOW_S + 30)).valid).toBe(true);

      const sinPlazo = makeKey('VERIFY_ONLY', new Date(at(NOW_S + 10)));
      const token2 = signQrToken(payload(sinPlazo.kid), sinPlazo.privateKey);
      expect(
        verifierFor(sinPlazo.verificationKey).verify(token2, at(NOW_S + 30)),
      ).toMatchObject({
        valid: false,
        reason: 'KEY_NO_LONGER_VALID',
      });
    });

    it.each([
      ['vacío', ''],
      ['sin prefijo', 'xx1.abc.def'],
      ['dos partes', 'ab1.abc'],
      ['caracteres no base64url', 'ab1.abc$.def'],
      ['demasiado largo', `ab1.${'a'.repeat(2000)}.b`],
    ])('rechaza un formato inválido (%s)', (_, token) => {
      const { verificationKey } = makeKey();
      expect(
        verifierFor(verificationKey).verify(token, at(NOW_S)),
      ).toMatchObject({
        valid: false,
        reason: 'MALFORMED',
      });
    });

    it.each<[string, Partial<QrPayload> | Record<string, unknown>]>([
      ['versión distinta', { v: 2 }],
      ['sub que no es uuid', { sub: 'laura@ejemplo.invalid' }],
      ['jti que no es uuid', { jti: '123' }],
      ['exp anterior a iat', { exp: NOW_S - 1 }],
      ['vida mayor a 120 s', { exp: NOW_S + 121 }],
      ['iat no entero', { iat: NOW_S + 0.5 }],
    ])('rechaza un payload inválido (%s)', (_, overrides) => {
      const { kid, privateKey, verificationKey } = makeKey();
      const token = signQrToken(
        { ...payload(kid), ...overrides } as QrPayload,
        privateKey,
      );
      expect(
        verifierFor(verificationKey).verify(token, at(NOW_S)),
      ).toMatchObject({
        valid: false,
        reason: 'INVALID_PAYLOAD',
      });
    });

    it('el payload nunca contiene nombre ni correo', () => {
      const { kid, privateKey } = makeKey();
      const token = signQrToken(payload(kid), privateKey);
      const json = Buffer.from(token.split('.')[1] ?? '', 'base64url').toString(
        'utf8',
      );
      expect(Object.keys(JSON.parse(json) as object).sort()).toEqual(
        ['exp', 'iat', 'jti', 'kid', 'sub', 'v'].sort(),
      );
    });
  });
});
