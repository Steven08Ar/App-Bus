process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://appbus_test:appbus_test_cambiar@localhost:5435/appbus_test';
process.env.JWT_ACCESS_SECRET ??=
  'secreto-e2e-de-prueba-con-mas-de-32-caracteres';
process.env.THROTTLE_LIMIT ??= '1000';
