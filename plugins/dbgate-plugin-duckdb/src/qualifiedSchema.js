function quoteIdentifier(value) {
  return `"${value.replace(/"/g, '""')}"`;
}

function qualifiedSchemaName(database, schema, currentDatabase) {
  return database === currentDatabase ? schema : `${quoteIdentifier(database)}.${quoteIdentifier(schema)}`;
}

function isQualifiedSchemaName(schema) {
  return typeof schema === 'string' && /^"(?:[^"]|"")*"\."(?:[^"]|"")*"$/.test(schema);
}

const schemaNameSql = `CASE WHEN database_name = current_database() THEN schema_name ELSE '"' || replace(database_name, '"', '""') || '"."' || replace(schema_name, '"', '""') || '"' END`;

module.exports = { qualifiedSchemaName, isQualifiedSchemaName, schemaNameSql };