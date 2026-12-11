const { schemaNameSql } = require('../../qualifiedSchema');

module.exports = `SELECT * FROM duckdb_views() WHERE internal = false and ((${schemaNameSql}) || '.' || view_name) =OBJECT_ID_CONDITION`;
