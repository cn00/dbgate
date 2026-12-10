module.exports = `SELECT * FROM duckdb_schemas() WHERE internal = false and database_name =DATABASE_NAME_CONDITION`;
