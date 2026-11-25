process.env.NODE_ENV ??= 'development';
process.env.DATABASE_URL ??=
  'postgresql://openapi:openapi@localhost:5432/openapi';
process.env.JWT_ACCESS_SECRET ??=
  'openapi-generation-placeholder-secret-32-chars';
