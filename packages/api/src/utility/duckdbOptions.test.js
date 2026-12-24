const simpleEncryptor = require('simple-encryptor');
const {
  encryptConnection,
  decryptConnection,
  maskConnection,
  recryptConnection,
  getInternalEncryptor,
  setEncryptionKey,
  duckdbSecretOptions,
} = require('./crypting');

test('exposes the shared DuckDB secret option names', () => {
  expect(duckdbSecretOptions).toEqual(
    expect.arrayContaining(['s3_access_key_id', 's3_secret_access_key', 'http_proxy_password', 'pg_oauth_token'])
  );
});

test('ordinary DuckDB options remain readable while secret options stay encrypted', () => {
  setEncryptionKey('duckdb-options-test-key-123456');
  const firstKey = getInternalEncryptor();
  const secondKey = simpleEncryptor.createEncryptor('second-test-key-123456');
  const connection = {
    duckdbOptions: {
      access_mode: 'READ_ONLY',
      debug_window_mode: 'true',
      http_proxy_password: 'secret',
      s3_access_key_id: 'access-key',
    },
  };
  const encrypted = encryptConnection(connection, firstKey);

  expect(encrypted.duckdbOptions.access_mode).toBe('READ_ONLY');
  expect(encrypted.duckdbOptions.http_proxy_password).toMatch(/^crypt:/);
  expect(encrypted.duckdbOptions.s3_access_key_id).toMatch(/^crypt:/);
  expect(encrypted.duckdbOptions.debug_window_mode).toBe('true');
  expect(maskConnection(encrypted).duckdbOptions).toEqual({
    access_mode: 'READ_ONLY',
    debug_window_mode: 'true',
    http_proxy_password: encrypted.duckdbOptions.http_proxy_password,
    s3_access_key_id: encrypted.duckdbOptions.s3_access_key_id,
  });
  expect(maskConnection(encrypted, firstKey).duckdbOptions).toEqual(maskConnection(encrypted).duckdbOptions);
  expect(decryptConnection(encrypted, firstKey)).toEqual(connection);
  expect(decryptConnection(recryptConnection(encrypted, firstKey, secondKey), secondKey)).toEqual(connection);
});

test('recovers ordinary options encrypted by the previous format', () => {
  setEncryptionKey('duckdb-options-test-key-123456');
  const encryption = getInternalEncryptor();
  const legacyConnection = {
    duckdbOptions: {
      debug_window_mode: 'crypt:' + encryption.encrypt('true'),
      s3_secret_access_key: 'crypt:' + encryption.encrypt('secret'),
    },
  };

  expect(maskConnection(legacyConnection).duckdbOptions).toEqual({
    debug_window_mode: 'true',
    s3_secret_access_key: legacyConnection.duckdbOptions.s3_secret_access_key,
  });
  expect(encryptConnection(legacyConnection).duckdbOptions).toEqual({
    debug_window_mode: 'true',
    s3_secret_access_key: legacyConnection.duckdbOptions.s3_secret_access_key,
  });
});
