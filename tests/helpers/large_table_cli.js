/**
 * Child-process harness for tests/cli.test.js: runs the real CLI router on `tv data tables --verbose`, with
 * the core table reader evaluated against a fake chart instead of CDP. The study's single table holds
 * TV_TEST_CELLS cells of TV_TEST_CELL_LENGTH characters each, so stdout carries a large JSON document.
 */
import { register, run } from '../../src/cli/router.js';
import { getPineTables } from '../../src/core/data.js';
import { fakeDeps, fakeStudy } from './fake_graphics.js';

export function bigCellText(index, length) {
  const head = `#${index}\n`;
  return head + 'x'.repeat(Math.max(0, length - head.length));
}

const cells = Number(process.env.TV_TEST_CELLS || 8);
const length = Number(process.env.TV_TEST_CELL_LENGTH || 40000);
const items = Array.from({ length: cells }, (_, i) => [i + 1, { tid: 0, row: i, col: 0, t: bigCellText(i, length) }]);
const _deps = fakeDeps([fakeStudy({ id: 'pa1', name: 'Large Export', collections: { dwgtablecells: { tableCells: items } } })]);

register('data', {
  description: 'test data',
  subcommands: new Map([['tables', {
    description: 'tables',
    options: {
      filter: { type: 'string', short: 'f' },
      verbose: { type: 'boolean', short: 'v' },
    },
    handler: (opts) => getPineTables({ study_filter: opts.filter, verbose: opts.verbose, _deps }),
  }]]),
});
await run(['node', 'tv', ...process.argv.slice(2)]);
