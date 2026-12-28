const { Writable } = require('stream');
const driver = require('./driver');

const quoteIdentifier = value => `"${value.replace(/"/g, '""')}"`;
const quoteString = value => `'${value.replace(/'/g, "''")}'`;

function columnType(column, format) {
  const type = (column.dataType || '').trim().toLowerCase();
  if (/^(tinyint|smallint|int|integer|int2|int4|bigint|int8)$/.test(type)) return 'BIGINT';
  if (/^(real|float|float4|float8|double|double precision)/.test(type)) return 'DOUBLE';
  if (/^(bool|boolean)$/.test(type)) return 'BOOLEAN';
  if (/^(bytea|blob|binary|varbinary)/.test(type)) return 'BLOB';
  if (format !== 'sqlite') {
    const decimal = type.match(/^(?:decimal|numeric)\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)$/);
    if (decimal && Number(decimal[1]) <= 38 && Number(decimal[2]) <= Number(decimal[1])) {
      return `DECIMAL(${Number(decimal[1])},${Number(decimal[2])})`;
    }
    if (/^date$/.test(type)) return 'DATE';
    if (/^(timestamp(?:\([0-6]\))? with time zone|timestamptz)$/.test(type)) return 'TIMESTAMPTZ';
    if (/^(timestamp(?:\([0-6]\))?(?: without time zone)?|datetime)$/.test(type)) return 'TIMESTAMP';
    if (/^time(?: without time zone)?$/.test(type)) return 'TIME';
  }
  return 'VARCHAR';
}

function normalizeValue(value) {
  if (value == null) return null;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return require('@duckdb/node-api').blobValue(value);
  if (typeof value === 'object') {
    if (value.$bigint != null) return String(value.$bigint);
    if (value.$decimal != null) return String(value.$decimal);
    if (value.$binary?.base64 != null) {
      return require('@duckdb/node-api').blobValue(Buffer.from(value.$binary.base64, 'base64'));
    }
    if (value.type === 'Buffer' && Array.isArray(value.data)) {
      return require('@duckdb/node-api').blobValue(Buffer.from(value.data));
    }
    return JSON.stringify(value);
  }
  return value;
}

class FileWriter extends Writable {
  constructor({ fileName, tableName, format }) {
    super({ objectMode: true });
    if (!fileName || (format !== 'parquet' && !tableName)) {
      throw new Error('DBGM-00000 Export file and table names are required');
    }
    this.fileName = fileName;
    this.tableName = format === 'parquet' ? 'export_data' : tableName;
    this.format = format;
    this.requireFixedStructure = true;
  }

  async initialize(header) {
    if (!header.__isStreamHeader || !header.columns?.length) {
      throw new Error('DBGM-00000 Export requires a non-empty column structure');
    }
    this.columns = header.columns;
    this.dbhan = await driver.connect({ databaseFile: this.format === 'duckdb' ? this.fileName : ':memory:' });
    const connection = this.dbhan.client;
    if (this.format === 'sqlite') {
      await connection.run(`ATTACH ${quoteString(this.fileName)} AS output (TYPE SQLITE)`);
    }
    this.target = `${this.format === 'sqlite' ? 'output.main.' : ''}${quoteIdentifier(this.tableName)}`;
    const columns = this.columns.map(col => `${quoteIdentifier(col.columnName)} ${columnType(col, this.format)}`);
    await connection.run(`CREATE TABLE ${this.target} (${columns.join(', ')})`);
    await connection.run('BEGIN TRANSACTION');
    this.statement = await connection.prepare(
      `INSERT INTO ${this.target} VALUES (${this.columns.map(() => '?').join(', ')})`
    );
  }

  _write(chunk, encoding, callback) {
    const work = async () => {
      if (chunk.__isStreamInfo) {
        if (chunk.info?.severity === 'error') {
          throw new Error(`DBGM-00000 ${chunk.info.message || 'Source stream failed'}`);
        }
        return;
      }
      if (!this.columns) {
        await this.initialize(chunk);
      } else {
        this.statement.bind(this.columns.map(column => normalizeValue(chunk[column.columnName])));
        await this.statement.run();
        this.statement.clearBindings();
      }
    };
    work().then(() => callback(), callback);
  }

  _final(callback) {
    const finish = async () => {
      if (!this.dbhan) throw new Error('DBGM-00000 Export received no column structure');
      this.statement.destroySync();
      this.statement = null;
      await this.dbhan.client.run('COMMIT');
      if (this.format === 'parquet') {
        await this.dbhan.client.run(`COPY ${this.target} TO ${quoteString(this.fileName)} (FORMAT PARQUET)`);
      }
    };
    finish().then(() => callback(), callback);
  }

  _destroy(error, callback) {
    const cleanup = async () => {
      try {
        if (this.statement) this.statement.destroySync();
      } finally {
        if (this.dbhan) await driver.close(this.dbhan);
      }
    };
    cleanup().then(
      () => callback(error),
      closeError =>
        callback(error ? new AggregateError([error, closeError], 'DBGM-00000 Export and cleanup failed') : closeError)
    );
  }
}

const parquetWriter = options => new FileWriter({ ...options, format: 'parquet' });
const sqliteWriter = options => new FileWriter({ ...options, format: 'sqlite' });
const duckdbWriter = options => new FileWriter({ ...options, format: 'duckdb' });

module.exports = { parquetWriter, sqliteWriter, duckdbWriter };
