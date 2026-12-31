const { Readable } = require('stream');
const ColumnMapTransformStream = require('./ColumnMapTransformStream');

async function mapRows(columns, rows) {
  const stream = Readable.from(rows).pipe(new ColumnMapTransformStream(columns));
  const result = [];
  for await (const row of stream) result.push(row);
  return result;
}

test('combines DataGrid filters on source fields before skipping and renaming columns', async () => {
  const columns = [
    { src: 'name', dst: 'label', filter: 'alpha' },
    { src: 'score', dst: 'score', filter: '>=10', skip: true },
  ];
  const rows = [
    { __isStreamHeader: true },
    { name: 'Alpha one', score: 10 },
    { name: 'Alpha two', score: 9 },
    { name: 'Beta', score: 20 },
  ];
  expect(await mapRows(columns, rows)).toEqual([{ label: 'Alpha one' }]);
});

test('preserves stream messages and matches null values', async () => {
  const info = { __isStreamInfo: true, info: { severity: 'error', message: 'source failed' } };
  expect(await mapRows([{ src: 'a', dst: 'b', filter: 'NULL' }], [info, { a: 2 }, { a: null }])).toEqual([
    info,
    { b: null },
  ]);
});

test('empty filters preserve ordinary column mapping', async () => {
  expect(await mapRows([{ src: 'a', dst: 'b', filter: '' }], [{ a: 1 }, { a: 2 }])).toEqual([{ b: 1 }, { b: 2 }]);
});
