const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

global.DBGATE_PACKAGES = { 'dbgate-tools': require('dbgate-tools') };
const driver = require('./driver');
const { duckdbWriter } = require('./fileWriter');

test('concurrent table writers commit independently and release the DuckDB file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-concurrent-'));
  const fileName = path.join(dir, 'export.duckdb');
  const tables = Array.from({ length: 5 }, (_, i) => 'items' + i);
  try {
    await Promise.all(tables.map((tableName, i) => pipeline(Readable.from([
      { __isStreamHeader: true, columns: [{ columnName: 'id', dataType: 'int' }] },
      { id: i },
    ]), duckdbWriter({ fileName, tableName }))));
    const db = await driver.connect({ databaseFile: fileName, isReadOnly: true });
    try {
      for (const [i, table] of tables.entries()) {
        const result = await db.client.runAndReadAll('SELECT id FROM ' + table);
        assert.deepEqual(result.getRowObjects(), [{ id: BigInt(i) }]);
      }
    } finally {
      await driver.close(db);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
