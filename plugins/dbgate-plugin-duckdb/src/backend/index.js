const driver = require('./driver');
const { parquetWriter, sqliteWriter, duckdbWriter } = require('./fileWriter');

module.exports = {
  packageName: 'dbgate-plugin-duckdb',
  drivers: [driver],
  shellApi: { parquetWriter, sqliteWriter, duckdbWriter },
};
