const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

global.DBGATE_PACKAGES = { 'dbgate-tools': require('dbgate-tools') };
const driver = require('./driver');
const { parquetWriter, sqliteWriter, duckdbWriter } = require('./fileWriter');

const header = {
  __isStreamHeader: true,
  columns: [
    { columnName: 'id', dataType: 'bigint' },
    { columnName: 'text"value', dataType: 'text' },
    { columnName: 'amount', dataType: 'numeric(20,4)' },
    { columnName: 'payload', dataType: 'bytea' },
  ],
};
const row = {
  id: { $bigint: '9007199254740993' },
  'text"value': "long 'text' " + 'a'.repeat(40000),
  amount: { $decimal: '1234567890123456.7890' },
  payload: { $binary: { base64: 'AAEC/w==' } },
};

async function write(writer, rows = [header, row]) {
  await pipeline(Readable.from(rows, { objectMode: true }), writer);
}

for (const format of ['parquet', 'duckdb', 'sqlite']) {
  test(`exports ${format} data and closes the output`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
    const fileName = path.join(dir, `data's.${format}`);
    const tableName = 'table"name';
    const makeWriter = { parquet: parquetWriter, duckdb: duckdbWriter, sqlite: sqliteWriter }[format];
    try {
      await write(makeWriter({ fileName, tableName }));
      if (format !== 'parquet') {
        await write(makeWriter({ fileName, tableName: 'empty' }), [header]);
      }
      assert.deepEqual(fs.readdirSync(dir), [path.basename(fileName)]);
      if (format === 'sqlite') {
        const { DatabaseSync } = require('node:sqlite');
        const sqlite = new DatabaseSync(fileName, { readOnly: true });
        try {
          assert.equal(sqlite.prepare('SELECT "text""value" AS value FROM "table""name"').get().value, row['text"value']);
        } finally {
          sqlite.close();
        }
      }

      const dbhan = await driver.connect({ databaseFile: format === 'duckdb' ? fileName : ':memory:' });
      try {
        if (format === 'sqlite') {
          await dbhan.client.run(`ATTACH '${fileName.replace(/'/g, "''")}' AS output (TYPE SQLITE)`);
        }
        const source = format === 'parquet'
          ? `read_parquet('${fileName.replace(/'/g, "''")}')`
          : `${format === 'sqlite' ? 'output.main.' : ''}"table""name"`;
        const result = await dbhan.client.runAndReadAll(`SELECT * FROM ${source}`);
        const resultRow = result.getRowObjects()[0];
        assert.equal(resultRow.id, 9007199254740993n);
        assert.equal(resultRow['text"value'], row['text"value']);
        assert.equal(resultRow.amount.toString(), row.amount.$decimal);
        assert.deepEqual(Array.from(resultRow.payload.bytes), [0, 1, 2, 255]);
        if (format !== 'parquet') {
          const empty = await dbhan.client.runAndReadAll(
            `SELECT count(*) AS count FROM ${format === 'sqlite' ? 'output.main.' : ''}"empty"`
          );
          assert.equal(empty.getRowObjects()[0].count, 0n);
        }
      } finally {
        await driver.close(dbhan);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('rejects duplicate table names rather than overwriting data', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
  const fileName = path.join(dir, 'data.duckdb');
  try {
    await write(duckdbWriter({ fileName, tableName: 'items' }));
    await assert.rejects(write(duckdbWriter({ fileName, tableName: 'items' })), /already exists/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('exports rows across multiple insert batches', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
  const fileName = path.join(dir, 'data.duckdb');
  const originalSetImmediate = global.setImmediate;
  let immediateCount = 0;
  global.setImmediate = callback => {
    immediateCount += 1;
    return originalSetImmediate(callback);
  };
  try {
    const rows = Array.from({ length: 2505 }, (_, id) => ({ id, title: `row-${id}` }));
    await write(duckdbWriter({ fileName, tableName: 'items' }), [
      { __isStreamHeader: true, columns: [{ columnName: 'id', dataType: 'bigint' }, { columnName: 'title' }] },
      ...rows,
    ]);
    const dbhan = await driver.connect({ databaseFile: fileName });
    try {
      const result = await dbhan.client.runAndReadAll('SELECT count(*) AS count, min(id) AS first, max(id) AS last FROM items');
      assert.deepEqual(result.getRowObjects()[0], { count: 2505n, first: 0n, last: 2504n });
    } finally {
      await driver.close(dbhan);
    }
    assert.ok(immediateCount > 0);
  } finally {
    global.setImmediate = originalSetImmediate;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('exports DuckDB tables into the source schema', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
  const fileName = path.join(dir, 'data.duckdb');
  try {
    await write(duckdbWriter({ fileName, tableName: 'items', schemaName: 'sales.performance' }));
    const dbhan = await driver.connect({ databaseFile: fileName });
    try {
      const result = await dbhan.client.runAndReadAll('SELECT count(*) AS count FROM "sales.performance".items');
      assert.equal(result.getRowObjects()[0].count, 1n);
    } finally {
      await driver.close(dbhan);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('exports when the database catalog and source schema have the same name', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
  const fileName = path.join(dir, 'spm.duckdb');
  try {
    await write(duckdbWriter({ fileName, tableName: 'employee', schemaName: 'spm' }));
    const dbhan = await driver.connect({ databaseFile: fileName });
    try {
      const result = await dbhan.client.runAndReadAll('SELECT count(*) AS count FROM "spm"."spm".employee');
      assert.equal(result.getRowObjects()[0].count, 1n);
    } finally {
      await driver.close(dbhan);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('exports temporal and boolean values through the appender', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
  const fileName = path.join(dir, 'data.duckdb');
  try {
    await write(duckdbWriter({ fileName, tableName: 'items' }), [
      {
        __isStreamHeader: true,
        columns: [
          { columnName: 'day', dataType: 'date' },
          { columnName: 'clock', dataType: 'time' },
          { columnName: 'created', dataType: 'timestamp(6)' },
          { columnName: 'enabled', dataType: 'boolean' },
        ],
      },
      { day: '2026-12-29', clock: '12:13:14.123456', created: '2026-12-29 12:13:14.123456', enabled: true },
    ]);
    const dbhan = await driver.connect({ databaseFile: fileName });
    try {
      const result = await dbhan.client.runAndReadAll(
        'SELECT CAST(day AS VARCHAR) AS "day", CAST(clock AS VARCHAR) AS clock, ' +
          'CAST(created AS VARCHAR) AS created, enabled FROM items'
      );
      assert.deepEqual(result.getRowObjects()[0], {
        day: '2026-12-29',
        clock: '12:13:14.123456',
        created: '2026-12-29 12:13:14.123456',
        enabled: true,
      });
    } finally {
      await driver.close(dbhan);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('reports source errors instead of exporting them as rows', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
  try {
    await assert.rejects(
      write(duckdbWriter({ fileName: path.join(dir, 'data.duckdb'), tableName: 'items' }), [
        header,
        { __isStreamInfo: true, info: { severity: 'error', message: 'source failed' } },
      ]),
      /source failed/
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('exports rows with a computed structure through copyStream', async () => {
  const copyStream = require(path.join(__dirname, '..', '..', '..', '..', 'packages', 'api', 'src', 'shell', 'copyStream'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
  const fileName = path.join(dir, 'data.duckdb');
  try {
    const input = Readable.from([{ title: 'first', count: 42 }, { title: 'second', count: null }], { objectMode: true });
    await copyStream(input, duckdbWriter({ fileName, tableName: 'items' }));
    const dbhan = await driver.connect({ databaseFile: fileName });
    try {
      const result = await dbhan.client.runAndReadAll('SELECT * FROM items ORDER BY title');
      assert.deepEqual(result.getRowObjects(), [
        { title: 'first', count: '42' },
        { title: 'second', count: null },
      ]);
    } finally {
      await driver.close(dbhan);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('preserves timestamp values that exceed DuckDB timestamp precision as text', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbgate-file-export-'));
  const fileName = path.join(dir, 'data.duckdb');
  try {
    await write(duckdbWriter({ fileName, tableName: 'items' }), [
      { __isStreamHeader: true, columns: [{ columnName: 'created', dataType: 'timestamp(9)' }] },
      { created: '2026-01-02 03:04:05.123456789' },
    ]);
    const dbhan = await driver.connect({ databaseFile: fileName });
    try {
      const result = await dbhan.client.runAndReadAll('SELECT created FROM items');
      assert.equal(result.getRowObjects()[0].created, '2026-01-02 03:04:05.123456789');
    } finally {
      await driver.close(dbhan);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
