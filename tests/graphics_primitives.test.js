import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { getPineLines, getPineBoxes, getPineLabels, getPinePolylines } from '../src/core/data.js';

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
