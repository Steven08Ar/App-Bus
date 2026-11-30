process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://appbus_test:appbus_test_cambiar@localhost:5435/appbus_test';
process.env.JWT_ACCESS_SECRET ??=
  'secreto-e2e-de-prueba-con-mas-de-32-caracteres';
process.env.PRIVACY_HMAC_SECRET ??= 'secreto-hmac-e2e-de-prueba-32-caracteres';
process.env.PRIVACY_POLICY_VERSION ??= '0.1.0-borrador';
process.env.THROTTLE_LIMIT ??= '1000';
process.env.THROTTLE_LOGIN_LIMIT ??= '100';
process.env.THROTTLE_REGISTER_LIMIT ??= '100';
process.env.THROTTLE_REFRESH_LIMIT ??= '100';
process.env.QR_KEY_ENCRYPTION_SECRET ??=
  'secreto-e2e-cifrado-qr-de-prueba-con-mas-de-32-caracteres';
process.env.RETENTION_JOB_ENABLED ??= 'false';
