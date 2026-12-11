const { schemaNameSql } = require('../../qualifiedSchema');

module.exports = `SELECT * from duckdb_columns() WHERE internal = false and ((${schemaNameSql}) || '.' || table_name) =OBJECT_ID_CONDITION`;
