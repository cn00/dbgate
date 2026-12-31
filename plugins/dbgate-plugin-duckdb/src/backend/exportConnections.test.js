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

test('empty OData and filtered tables are skipped and the next queued table is written', async () => {
  const copyStream = require('../../../../packages/api/src/shell/copyStream');
  const restDataReader = require('../../../../packages/api/src/shell/restDataReader');
  const runExportQueue = require('../../../../packages/api/src/shell/runExportQueue');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-empty-'));
  const fileName = path.join(dir, 'export.duckdb');
  const messages = [];
  const originalSend = process.send;
  process.send = message => messages.push(message);
  try {
    const tasks = ['empty', 'filtered', 'later'].map(tableName => async () => {
      const reader = await restDataReader({
        conid: 'local',
        endpoint: '/' + tableName,
        loadDefinition: async () => ({}),
        executeRequest: async () => ({ data: { value: tableName === 'empty' ? [] : [{ id: 1 }] } }),
      });
      const columns = tableName === 'filtered' ? [{ src: 'id', dst: 'id', filter: '>5' }] : null;
      await copyStream(reader, duckdbWriter({ fileName, tableName }), { progressName: tableName, columns });
      if (tableName !== 'later') assert.equal(fs.existsSync(fileName), false);
    });
    await runExportQueue(tasks, 1);
    assert.deepEqual(messages.filter(m => m.skippedEmpty).map(m => m.progressName), ['empty', 'filtered']);
    assert.equal(messages.some(m => m.status === 'error' || m.msgtype === 'copyStreamError'), false);
    const db = await driver.connect({ databaseFile: fileName, isReadOnly: true });
    try {
      const result = await db.client.runAndReadAll('SELECT count(*) AS n FROM later');
      assert.deepEqual(result.getRowObjects(), [{ n: 1n }]);
    } finally {
      await driver.close(db);
    }
  } finally {
    if (originalSend) process.send = originalSend;
    else delete process.send;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
