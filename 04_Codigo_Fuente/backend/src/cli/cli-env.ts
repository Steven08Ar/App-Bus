process.env.NODE_ENV ??= 'development';
process.env.DATABASE_URL ??=
  'postgresql://openapi:openapi@localhost:5434/openapi';
process.env.JWT_ACCESS_SECRET ??=
  'openapi-generation-placeholder-secret-32-chars';
process.env.PRIVACY_HMAC_SECRET ??= 'openapi-generation-hmac-placeholder-32';
process.env.PRIVACY_POLICY_VERSION ??= '0.1.0-borrador';
