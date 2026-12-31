const { Writable } = require('stream');
const driver = require('./driver');
const openExportConnection = require('./exportConnections');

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

function parseDecimal(value, type) {
  const match = String(value).trim().match(/^([+-]?)(\d+)(?:\.(\d+))?$/);
  if (!match) throw new Error(`DBGM-00000 Invalid decimal value: ${value}`);
  const fraction = match[3] || '';
  const extra = fraction.slice(type.scale);
  if (extra && /[1-9]/.test(extra)) {
    throw new Error(`DBGM-00000 Decimal value has more than ${type.scale} fractional digits: ${value}`);
  }
  const scaled = `${match[2]}${fraction.slice(0, type.scale).padEnd(type.scale, '0')}`;
  return require('@duckdb/node-api').decimalValue(BigInt(`${match[1]}${scaled}`), type.width, type.scale);
}

function parseDateTime(value) {
  const match = String(value).match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?)?(Z|[+-]\d{2}:\d{2})?$/
  );
  if (!match) return null;
  return {
    date: { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) },
    time: {
      hour: Number(match[4] || 0),
      min: Number(match[5] || 0),
      sec: Number(match[6] || 0),
      micros: Number((match[7] || '').slice(0, 6).padEnd(6, '0')),
    },
    hasTime: match[4] != null,
    timezone: match[8],
  };
}

function appenderValue(value, type) {
  const duckdb = require('@duckdb/node-api');
  value = normalizeValue(value);
  if (value == null) return null;

  switch (type.typeId) {
    case duckdb.DuckDBTypeId.BIGINT:
      return BigInt(value);
    case duckdb.DuckDBTypeId.DOUBLE:
      return Number(value);
    case duckdb.DuckDBTypeId.BOOLEAN:
      if (typeof value === 'string') return !/^(false|0|no)$/i.test(value);
      return Boolean(value);
    case duckdb.DuckDBTypeId.VARCHAR:
      return typeof value === 'string' ? value : String(value);
    case duckdb.DuckDBTypeId.BLOB:
      return value.bytes != null ? value : duckdb.blobValue(Buffer.from(value));
    case duckdb.DuckDBTypeId.DECIMAL:
      return parseDecimal(value, type);
    case duckdb.DuckDBTypeId.DATE: {
      const parsed = parseDateTime(value);
      if (!parsed) throw new Error(`DBGM-00000 Invalid date value: ${value}`);
      return duckdb.dateValue(parsed.date);
    }
    case duckdb.DuckDBTypeId.TIME: {
      const match = String(value).match(/^(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?$/);
      if (!match) throw new Error(`DBGM-00000 Invalid time value: ${value}`);
      return duckdb.timeValue({
        hour: Number(match[1]),
        min: Number(match[2]),
        sec: Number(match[3]),
        micros: Number((match[4] || '').slice(0, 6).padEnd(6, '0')),
      });
    }
    case duckdb.DuckDBTypeId.TIMESTAMP:
    case duckdb.DuckDBTypeId.TIMESTAMP_TZ: {
      const parsed = typeof value === 'string' ? parseDateTime(value) : null;
      if (value instanceof Date) return type.typeId === duckdb.DuckDBTypeId.TIMESTAMP_TZ
        ? duckdb.timestampTZValue(BigInt(value.getTime()) * 1000n)
        : duckdb.timestampValue(BigInt(value.getTime()) * 1000n);
      if (!parsed?.hasTime || parsed.timezone) {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) throw new Error(`DBGM-00000 Invalid timestamp value: ${value}`);
        const micros = BigInt(date.getTime()) * 1000n;
        return type.typeId === duckdb.DuckDBTypeId.TIMESTAMP_TZ
          ? duckdb.timestampTZValue(micros)
          : duckdb.timestampValue(micros);
      }
      return type.typeId === duckdb.DuckDBTypeId.TIMESTAMP_TZ
        ? duckdb.DuckDBTimestampTZValue.fromParts(parsed)
        : duckdb.DuckDBTimestampValue.fromParts(parsed);
    }
    default:
      return value;
  }
}

class FileWriter extends Writable {
  constructor({ fileName, tableName, schemaName, format }) {
    super({ objectMode: true });
    if (!fileName || (format !== 'parquet' && !tableName)) {
      throw new Error('DBGM-00000 Export file and table names are required');
    }
    this.fileName = fileName;
    this.tableName = format === 'parquet' ? 'export_data' : tableName;
    this.schemaName = format === 'sqlite' ? null : schemaName || null;
    this.format = format;
    this.requireFixedStructure = true;
    this.rowCount = 0;
  }

  async initialize(header) {
    if (!header.__isStreamHeader || !header.columns?.length) {
      throw new Error('DBGM-00000 Export requires a non-empty column structure');
    }
    this.columns = header.columns;
    this.dbhan = this.format === 'duckdb'
      ? await openExportConnection(this.fileName)
      : await driver.connect({ databaseFile: ':memory:' });
    const connection = this.dbhan.client;
    if (this.format === 'sqlite') {
      await connection.run(`ATTACH ${quoteString(this.fileName)} AS output (TYPE SQLITE)`);
      this.catalogName = 'output';
      this.schemaName = 'main';
    } else {
      const databaseResult = await connection.runAndReadAll('SELECT current_database() AS name');
      this.catalogName = databaseResult.getRowObjects()[0].name;
      this.schemaName = this.schemaName || 'main';
      await connection.run(
        `CREATE SCHEMA IF NOT EXISTS ${quoteIdentifier(this.catalogName)}.${quoteIdentifier(this.schemaName)}`
      );
    }
    this.target = `${quoteIdentifier(this.catalogName)}.${quoteIdentifier(this.schemaName)}.${quoteIdentifier(
      this.tableName
    )}`;
    const columns = this.columns.map(col => `${quoteIdentifier(col.columnName)} ${columnType(col, this.format)}`);
    await connection.run(`CREATE TABLE ${this.target} (${columns.join(', ')})`);
    await connection.run('BEGIN TRANSACTION');
    this.appender = await connection.createAppender(
      this.tableName,
      this.schemaName,
      this.catalogName
    );
    const duckdb = require('@duckdb/node-api');
    this.chunkWriter = duckdb.DuckDBDataChunkWriter.forAppender(this.appender, {
      converter: (value, type) => appenderValue(value, type),
    });
    this.columnNames = this.columns.map(column => column.columnName);
  }

  append(chunk) {
    this.chunkWriter.appendRow(
      this.columnNames.map(columnName => chunk[columnName])
    );
    this.rowCount += 1;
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
        this.append(chunk);
        if (this.rowCount % 2048 === 0) {
          await new Promise(resolve => setImmediate(resolve));
        }
      }
    };
    work().then(() => callback(), callback);
  }

  _final(callback) {
    const finish = async () => {
      // A dynamic source with no matching rows never emits a fixed header.
      // No file or transaction has been opened, so there is nothing to commit.
      if (!this.dbhan) {
        this.skippedEmpty = true;
        return;
      }
      this.chunkWriter.flush();
      const appender = this.appender;
      this.appender = null;
      appender.closeSync();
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
        if (this.appender) this.appender.closeSync();
      } finally {
        if (this.dbhan?.close) await this.dbhan.close();
        else if (this.dbhan) await driver.close(this.dbhan);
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
