const REDACTED = '[REDACTADO]';

const PATTERNS: Array<[RegExp, string]> = [
  // Mensajes de error de consultas SQL: "params: valor1,valor2" pueden incluir
  // correos, hashes o tokens.
  [/(params:\s*)[^\n]*/gi, `$1${REDACTED}`],
  // Cabeceras o valores Bearer.
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, `$1${REDACTED}`],
  // Pares clave/valor JSON o texto con campos sensibles.
  [
    /("?(?:password|passwordHash|password_hash|refreshToken|accessToken|token|token_hash|qrToken|authorization)"?\s*[:=]\s*)("[^"]*"|[^\s,}]+)/gi,
    `$1"${REDACTED}"`,
  ],
];

/**
 * Elimina de un texto destinado a registros los fragmentos que pueden contener
 * datos personales o secretos (parámetros SQL, tokens, contraseñas).
 */
export function redactSensitive(text: string): string {
  return PATTERNS.reduce(
    (acc, [pattern, replacement]) => acc.replace(pattern, replacement),
    text,
  );
}
