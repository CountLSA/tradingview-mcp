import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { getPineLines, getPineBoxes, getPineLabels, getPinePolylines, getPineTables } from '../src/core/data.js';
import { fakeDeps, fakeStudy } from './helpers/fake_graphics.js';

test('native primitive properties, ownership, and ordered points are preserved', async () => {
  const primitives = {
    dwglines: ['lines', { id: 1, x1: 1, y1: 2.123456789, x2: 3, y2: 4, st: 'dot', w: 2 }],
    dwgboxes: ['boxes', { id: 2, x1: 1, x2: 3, y1: 5, y2: 2, t: 'a|b', tc: 42 }],
    dwglabels: ['labels', { id: 3, x: 1, y: 2, t: 'full text', st: 'tup' }],
    dwgpolylines: ['polylines', { id: 4, points: [{ x: 9, y: 3 }, { x: 1, y: 7 }], cls: true, fc: 4 }],
  };
  const pc = Object.fromEntries(Object.entries(primitives).map(([k, [name, value]]) => [k,
    new Map([[name, new Map([[false, { _primitivesDataById: new Map([[value.id, value]]) }]])]])]));
  const source = { id: () => 'study', metaInfo: () => ({ description: 'Study' }), _graphics: { _primitivesCollection: pc } };
  const window = { TradingViewApi: { _activeChartWidgetWV: { value: () => ({ _chartWidget: { model: () => ({ model: () => ({ dataSources: () => [source] }) }) } }) } } };
  const _deps = { evaluate: async expression => runInNewContext(expression, { window }) };
  const lines = await getPineLines({ _deps, verbose: true });
  assert.equal(lines.studies[0].study_id, 'study');
  assert.equal(lines.studies[0].all_lines[0].raw.y1, 2.123456789);
  const boxes = await getPineBoxes({ _deps, verbose: true });
  assert.equal(boxes.studies[0].all_boxes[0].raw.t, 'a|b');
  const labels = await getPineLabels({ _deps, verbose: true });
  assert.equal(labels.studies[0].labels[0].raw.st, 'tup');
  const polys = await getPinePolylines({ _deps });
  assert.deepEqual(JSON.parse(JSON.stringify(polys.studies[0].polylines[0].raw.points)), [{ x: 9, y: 3 }, { x: 1, y: 7 }]);
  const summary = await getPineBoxes({ _deps });
  assert.deepEqual(Object.keys(summary.studies[0]), ['name', 'total_boxes', 'zones']);
});

// ── Pine tables: verbose native cells and the unchanged formatted rows ──

const LONG_TEXT = 'PAX|1\n' + 'R|'.repeat(60000) + 'end';

function tableStudies(shape) {
  return [
    fakeStudy({ id: 'tblA', name: 'Export', shape, collections: { dwgtablecells: { tableCells: [
      [11, { tid: 0, row: 0, col: 0, t: 'META|x' }],
      [12, { tid: 0, row: 1, col: 0, t: '' }],                       // empty cell
      [13, { tid: 0, row: 2, col: 0, t: '  a|b\nc|d\r\n ' }],        // spaces, LF and CRLF kept as drawn
      [14, { tid: 0, row: 2, col: 0, t: 'duplicate' }],              // same coordinates, separate cell
      [15, { tid: 2, row: 0, col: 1, t: LONG_TEXT }],                // second table, very long text
      [16, { row: 3, col: 0, t: 'no tid' }],                         // native cell without tid
    ] } } }),
    fakeStudy({ id: 'tblB', name: 'Export', shape, collections: { dwgtablecells: { tableCells: [
      [21, { tid: 0, row: 0, col: 0, t: 'other study, same name' }],
    ] } } }),
  ];
}

for (const shape of ['nested', 'direct']) {
  test(`verbose tables return every native cell exactly (${shape} collection)`, async () => {
    const result = await getPineTables({ _deps: fakeDeps(tableStudies(shape)), verbose: true });
    assert.equal(result.success, true);
    assert.equal(result.study_count, 2);
    const [a, b] = result.studies;
    assert.deepEqual([a.name, a.study_id, a.total_cells, b.name, b.study_id, b.total_cells],
      ['Export', 'tblA', 6, 'Export', 'tblB', 1]);
    assert.deepEqual(a.cells, [
      { id: 11, tid: 0, row: 0, col: 0, text: 'META|x' },
      { id: 12, tid: 0, row: 1, col: 0, text: '' },
      { id: 13, tid: 0, row: 2, col: 0, text: '  a|b\nc|d\r\n ' },
      { id: 14, tid: 0, row: 2, col: 0, text: 'duplicate' },
      { id: 15, tid: 2, row: 0, col: 1, text: LONG_TEXT },
      { id: 16, tid: null, row: 3, col: 0, text: 'no tid' },
    ]);
    assert.equal(a.cells[4].text.length, LONG_TEXT.length);
    assert.deepEqual(b.cells, [{ id: 21, tid: 0, row: 0, col: 0, text: 'other study, same name' }]);
    assert.ok(!('tables' in a), 'verbose output does not repeat the text as formatted rows');
  });
}

test('verbose table cells keep null for missing native fields', async () => {
  const deps = fakeDeps([fakeStudy({ id: 's', name: 'S', collections: { dwgtablecells: { tableCells: [
    [1, {}], [2, { tid: 1, row: 0, col: 0, t: 0 }],
  ] } } })]);
  const { studies } = await getPineTables({ _deps: deps, verbose: true });
  assert.deepEqual(studies[0].cells, [
    { id: 1, tid: null, row: null, col: null, text: null },
    { id: 2, tid: 1, row: 0, col: 0, text: 0 },
  ]);
});

test('table study_filter narrows both modes by name substring', async () => {
  const deps = fakeDeps([...tableStudies('nested'), fakeStudy({ id: 'z', name: 'Other', collections: {
    dwgtablecells: { tableCells: [[1, { tid: 0, row: 0, col: 0, t: 'x' }]] } } })]);
  assert.deepEqual((await getPineTables({ _deps: deps, verbose: true, study_filter: 'Other' })).studies.map(s => s.study_id), ['z']);
  assert.deepEqual((await getPineTables({ _deps: deps, study_filter: 'Other' })).studies, [{ name: 'Other', tables: [{ rows: ['x'] }] }]);
  assert.deepEqual(await getPineTables({ _deps: deps, verbose: true, study_filter: 'Missing' }), { success: true, study_count: 0, studies: [] });
});

test('default table mode keeps its formatted rows', async () => {
  const result = await getPineTables({ _deps: fakeDeps(tableStudies('nested')) });
  assert.deepEqual(result, {
    success: true,
    study_count: 2,
    studies: [
      { name: 'Export', tables: [
        // tid missing -> table 0; empty cells dropped; a later duplicate replaces the earlier cell; columns joined
        { rows: ['META|x', 'duplicate', 'no tid'] },
        { rows: [LONG_TEXT] },
      ] },
      { name: 'Export', tables: [{ rows: ['other study, same name'] }] },
    ],
  });
});
