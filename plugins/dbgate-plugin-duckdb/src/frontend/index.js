import driver from './driver';

export default {
  packageName: 'dbgate-plugin-duckdb',
  drivers: [driver],
  fileFormats: [
    {
      storageType: 'parquet',
      extension: 'parquet',
      name: 'Parquet',
      writerFunc: 'parquetWriter@dbgate-plugin-duckdb',
    },
    ...['sqlite', 'duckdb'].map(format => ({
      storageType: format,
      extension: format,
      name: format === 'sqlite' ? 'SQLite' : 'DuckDB',
      writerFunc: `${format}Writer@dbgate-plugin-duckdb`,
      getDefaultOutputName: sourceName => sourceName,
      getOutputParams: (sourceName, values) => ({
        fileName: `data.${format}`,
        tableName: values[`targetName_${sourceName}`] || sourceName,
      }),
    })),
  ],
};
