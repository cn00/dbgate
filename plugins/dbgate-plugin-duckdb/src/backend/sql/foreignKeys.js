module.exports = `SELECT * FROM duckdb_constraints() WHERE constraint_type = 'FOREIGN KEY' and database_name =DATABASE_NAME_CONDITION and schema_name =SCHEMA_NAME_CONDITION`;
