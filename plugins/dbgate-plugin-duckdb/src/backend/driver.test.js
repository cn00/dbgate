const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

global.DBGATE_PACKAGES = { 'dbgate-tools': require('dbgate-tools') };
const driver = require('./driver');

test('opens DuckDB files in the requested access mode', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-duckdb-'));
  const databaseFile = path.join(directory, 'test.duckdb');

  try {
    const writable = await driver.connect({ databaseFile });
    try {
      await writable.client.run('CREATE TABLE items (id INTEGER)');
      await writable.client.run('INSERT INTO items VALUES (1)');
    } finally {
      await driver.close(writable);
    }

    const readonly = await driver.connect({
      databaseFile,
      isReadOnly: true,
      duckdbOptions: { access_mode: 'READ_WRITE' },
    });
    try {
      const result = await readonly.client.runAndReadAll('SELECT * FROM items');
      assert.equal(result.getRowObjects()[0].id, 1);
      await assert.rejects(readonly.client.run('INSERT INTO items VALUES (2)'), /read.only/i);
    } finally {
      await driver.close(readonly);
    }

    const writableAgain = await driver.connect({ databaseFile, isReadOnly: false, duckdbOptions: { threads: '1' } });
    try {
      await writableAgain.client.run('INSERT INTO items VALUES (2)');
      const settings = await writableAgain.client.runAndReadAll("SELECT current_setting('threads') AS threads");
      assert.equal(Number(settings.getRowObjects()[0].threads), 1);
    } finally {
      await driver.close(writableAgain);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('exposes DuckDB option descriptions and accepts automatic access mode', async () => {
  assert.match(driver.getConnectionOptions().access_mode, /READ_ONLY/);
  const instance = await driver.connect({ databaseFile: ':memory:', duckdbOptions: { access_mode: 'AUTOMATIC' } });
  try {
    await instance.client.run('CREATE TABLE items (id INTEGER)');
  } finally {
    await driver.close(instance);
  }
});

test('formats TIMESTAMPTZ values as timezone-aware strings', async () => {
  const dbhan = await driver.connect({ databaseFile: ':memory:' });
  try {
    const raw = await dbhan.client.runAndReadAll(
      "SELECT TIMESTAMPTZ '2026-12-17 07:44:08.679275+00' AS created_at"
    );
    const expected = raw.getRowObjects()[0].created_at.toString();
    const result = await driver.query(
      dbhan,
      "SELECT TIMESTAMPTZ '2026-12-17 07:44:08.679275+00' AS created_at"
    );

    assert.equal(result.rows[0].created_at, expected);
    assert.match(result.rows[0].created_at, /\.679275[+-]\d{2}/);
  } finally {
    await driver.close(dbhan);
  }
});

test('access mode updates the application read-only flag without changing legacy connections', () => {
  assert.equal(driver.beforeConnectionSave({ isReadOnly: true }).isReadOnly, true);
  assert.equal(driver.beforeConnectionSave({ duckdbOptions: { access_mode: 'READ_ONLY' } }).isReadOnly, true);
  assert.equal(
    driver.beforeConnectionSave({ isReadOnly: true, duckdbOptions: { access_mode: 'READ_WRITE' } }).isReadOnly,
    false
  );
  assert.equal(
    driver.beforeConnectionSave({ isReadOnly: true, duckdbOptions: { access_mode: 'AUTOMATIC' } }).isReadOnly,
    false
  );
});

test('lists schemas from the connected and attached databases', async () => {
  const dbhan = await driver.connect({ databaseFile: ':memory:' });
  try {
    await dbhan.client.run(`ATTACH ':memory:' AS "attached.db"`);
    await dbhan.client.run('CREATE SCHEMA local_schema');
    await dbhan.client.run('CREATE SCHEMA "attached.db"."shared"');
    const schemas = await driver.listSchemas(dbhan);
    assert.ok(schemas.some(schema => schema.schemaName === 'local_schema'));
    assert.ok(schemas.some(schema => schema.schemaName === '"attached.db"."shared"'));
    assert.ok(!schemas.some(schema => schema.schemaName === 'information_schema'));
  } finally {
    await driver.close(dbhan);
  }
});

test('reports the connected database without exposing attached databases as separate connections', async () => {
  const dbhan = await driver.connect({ databaseFile: ':memory:' });
  try {
    await dbhan.client.run(`ATTACH ':memory:' AS attached`);
    assert.deepEqual(await driver.listDatabases(dbhan), [{ name: 'memory' }]);
  } finally {
    await driver.close(dbhan);
  }
});

test('saves DuckDB connections as single-database connections', () => {
  const connection = driver.beforeConnectionSave({ databaseFile: '/tmp/test.duckdb', singleDatabase: false });
  assert.equal(connection.singleDatabase, true);
  assert.equal(connection.defaultDatabase, 'test.duckdb');
  assert.equal(driver.beforeConnectionSave({ databaseFile: 'C:\\data\\test.duckdb' }).defaultDatabase, 'test.duckdb');
});
