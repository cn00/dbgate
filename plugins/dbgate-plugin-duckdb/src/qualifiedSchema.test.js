const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DuckDBInstance } = require('@duckdb/node-api');
const { qualifiedSchemaName, isQualifiedSchemaName, schemaNameSql } = require('./qualifiedSchema');

test('attached schema names match DuckDB metadata and preserve quoted identifiers', async () => {
  const instance = await DuckDBInstance.create(':memory:');
  const connection = await instance.connect();
  try {
    await connection.run(`ATTACH ':memory:' AS "attached.db"`);
    await connection.run('CREATE SCHEMA "attached.db"."shared"');
    await connection.run('CREATE TABLE "attached.db"."shared"."items" (value VARCHAR)');
    await connection.run(`INSERT INTO "attached.db"."shared"."items" VALUES ('attached')`);
    const result = await connection.runAndReadAll(
      `SELECT database_name, schema_name, ${schemaNameSql} AS qualified_schema FROM duckdb_tables() WHERE table_name = 'items'`
    );
    const [row] = result.getRowObjects();
    const name = qualifiedSchemaName(row.database_name, row.schema_name, 'memory');
    assert.equal(name, '"attached.db"."shared"');
    assert.equal(row.qualified_schema, name);
    assert.equal(isQualifiedSchemaName(name), true);
    assert.equal(qualifiedSchemaName('memory', 'main', 'memory'), 'main');
    assert.equal(isQualifiedSchemaName('main'), false);
    assert.equal(isQualifiedSchemaName(qualifiedSchemaName('a"b', 's.s', 'memory')), true);
    const filtered = await connection.runAndReadAll(
      `SELECT table_name FROM duckdb_tables() WHERE (${schemaNameSql}) || '.' || table_name = '${name}.items'`
    );
    assert.equal(filtered.getRowObjects().length, 1);
    const preview = await connection.runAndReadAll(`SELECT * FROM ${name}."items"`);
    assert.equal(preview.getRowObjects()[0].value, 'attached');
  } finally {
    connection.disconnectSync();
    instance.closeSync();
  }
});
