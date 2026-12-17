/**
 * CLI unit tests — no TradingView connection needed.
 * Tests: help output, pine analyze, pine check, error handling, exit codes, complete large JSON on a pipe.
 *
 * Run: node --test tests/cli.test.js
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, execSync, spawn } from 'child_process';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { writeFileSync, unlinkSync } from 'fs';

function require_fs() { return { writeFileSync, unlinkSync }; }

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI = join(__dirname, '..', 'src', 'cli', 'index.js');

function run(args, opts = {}) {
  try {
    const stdout = execFileSync('node', [CLI, ...args], {
      encoding: 'utf-8',
      timeout: 15000,
      ...opts,
    });
    return { stdout, exitCode: 0 };
  } catch (err) {
    return {
      stdout: err.stdout || '',
      stderr: err.stderr || '',
      exitCode: err.status,
    };
  }
}

describe('CLI — help and routing', () => {
  it('--help shows command list', () => {
    const { stdout, exitCode } = run(['--help']);
    assert.equal(exitCode, 0);
    assert.ok(stdout.includes('Usage: tv'));
    assert.ok(stdout.includes('status'));
    assert.ok(stdout.includes('pine'));
    assert.ok(stdout.includes('quote'));
  });

  it('-h is same as --help', () => {
    const { stdout, exitCode } = run(['-h']);
    assert.equal(exitCode, 0);
    assert.ok(stdout.includes('Usage: tv'));
  });

  it('no args shows help', () => {
    const { stdout, exitCode } = run([]);
    assert.equal(exitCode, 0);
    assert.ok(stdout.includes('Usage: tv'));
  });

  it('unknown command exits 1', () => {
    const { exitCode, stderr } = run(['nonexistent']);
    assert.equal(exitCode, 1);
    assert.ok(stderr.includes('Unknown command'));
  });

  it('pine --help shows subcommands', () => {
    const { stdout, exitCode } = run(['pine', '--help']);
    assert.equal(exitCode, 0);
    assert.ok(stdout.includes('get'));
    assert.ok(stdout.includes('set'));
    assert.ok(stdout.includes('compile'));
    assert.ok(stdout.includes('analyze'));
    assert.ok(stdout.includes('check'));
  });

  it('ohlcv --help shows options', () => {
    const { stdout, exitCode } = run(['ohlcv', '--help']);
    assert.equal(exitCode, 0);
    assert.ok(stdout.includes('--count'));
    assert.ok(stdout.includes('--summary'));
  });
});

describe('CLI — pine analyze (offline)', () => {
  it('analyzes clean v6 script', () => {
    const source = '//@version=6\nindicator("test")\nplot(close)';
    const { stdout, exitCode } = run(['pine', 'analyze'], { input: source });
    assert.equal(exitCode, 0);
    const result = JSON.parse(stdout);
    assert.equal(result.success, true);
    assert.equal(result.issue_count, 0);
  });

  it('detects array out of bounds', () => {
    const source = '//@version=6\nindicator("test")\narr = array.from(1, 2, 3)\nval = array.get(arr, 5)';
    const { stdout, exitCode } = run(['pine', 'analyze'], { input: source });
    assert.equal(exitCode, 0);
    const result = JSON.parse(stdout);
    assert.equal(result.issue_count, 1);
    assert.ok(result.diagnostics[0].message.includes('out of bounds'));
  });

  it('detects strategy.entry without strategy()', () => {
    const source = '//@version=6\nindicator("test")\nstrategy.entry("long", strategy.long)';
    const { stdout, exitCode } = run(['pine', 'analyze'], { input: source });
    assert.equal(exitCode, 0);
    const result = JSON.parse(stdout);
    assert.ok(result.diagnostics.some(d => d.message.includes('strategy()')));
  });

  it('errors without input', () => {
    // When stdin is a TTY (no pipe), analyze should error
    const { exitCode, stderr } = run(['pine', 'analyze']);
    assert.equal(exitCode, 1);
    assert.ok(stderr.includes('No source provided'));
  });

  it('reads --file flag', () => {
    const { writeFileSync, unlinkSync } = require_fs();
    const tmpFile = join(__dirname, '_test_script.pine');
    writeFileSync(tmpFile, '//@version=6\nindicator("test")\nplot(close)');
    try {
      const { stdout, exitCode } = run(['pine', 'analyze', '--file', tmpFile]);
      assert.equal(exitCode, 0);
      const result = JSON.parse(stdout);
      assert.equal(result.success, true);
    } finally {
      unlinkSync(tmpFile);
    }
  });
});

describe('CLI — pine check (server compile)', () => {
  it('compiles valid Pine Script', () => {
    const source = '//@version=6\nindicator("test")\nplot(close)';
    const { stdout, exitCode } = run(['pine', 'check'], { input: source });
    assert.equal(exitCode, 0);
    const result = JSON.parse(stdout);
    assert.equal(result.success, true);
    assert.equal(result.compiled, true);
  });

  it('returns errors for invalid Pine Script', () => {
    const source = '//@version=6\nindicator("test")\nplot(nonexistent_var)';
    const { stdout, exitCode } = run(['pine', 'check'], { input: source });
    assert.equal(exitCode, 0);
    const result = JSON.parse(stdout);
    assert.equal(result.compiled, false);
    assert.ok(result.error_count > 0);
  });
});

describe('CLI — data tables --verbose and large JSON through a pipe', () => {
  const HARNESS = join(__dirname, 'helpers', 'large_table_cli.js');

  // Spawns the harness with stdout as a pipe. The reader holds the pipe for `holdMs` before reading, so the
  // child has to wait for its output to drain; `closeAfterBytes` closes the pipe early, like `| head -c N`.
  function runThroughPipe(args, env, { holdMs = 0, closeAfterBytes = null } = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [HARNESS, ...args], {
        env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'],
      });
      const out = [];
      const err = [];
      let outBytes = 0;
      child.on('error', reject);
      child.stderr.on('data', c => err.push(c));
      child.stdout.on('data', c => {
        out.push(c);
        outBytes += c.length;
        if (closeAfterBytes !== null && outBytes >= closeAfterBytes) child.stdout.destroy();
      });
      child.on('close', exitCode => resolve({
        stdout: Buffer.concat(out).toString('utf-8'), stderr: Buffer.concat(err).toString('utf-8'), exitCode,
      }));
      if (holdMs > 0) {
        child.stdout.pause();
        setTimeout(() => child.stdout.resume(), holdMs);
      }
    });
  }

  function expectedText(index, length) {
    const head = `#${index}\n`;
    return head + 'x'.repeat(length - head.length);
  }

  it('data tables --help lists --verbose', () => {
    const { stdout, exitCode } = run(['data', 'tables', '--help']);
    assert.equal(exitCode, 0);
    assert.ok(stdout.includes('--verbose'));
    assert.ok(stdout.includes('--filter'));
  });

  for (const [cells, length, holdMs] of [[8, 40000, 300], [64, 40000, 500], [1, 0, 0]]) {
    it(`delivers ${cells} cell(s) of ${length} characters completely to a reader that waits ${holdMs} ms`, async () => {
      const { stdout, stderr, exitCode } = await runThroughPipe(['data', 'tables', '-f', 'Large', '--verbose'],
        { TV_TEST_CELLS: String(cells), TV_TEST_CELL_LENGTH: String(length) }, { holdMs });
      assert.equal(exitCode, 0, stderr);
      assert.ok(stdout.endsWith('}\n'), 'stdout ends with the complete JSON document');
      const result = JSON.parse(stdout);
      assert.equal(result.success, true);
      assert.equal(result.studies[0].study_id, 'pa1');
      assert.equal(result.studies[0].cells.length, cells);
      result.studies[0].cells.forEach((cell, i) => {
        assert.deepEqual({ tid: cell.tid, row: cell.row, col: cell.col }, { tid: 0, row: i, col: 0 });
        assert.equal(cell.text, length === 0 ? `#${i}\n` : expectedText(i, length));
      });
    });
  }

  it('reports incomplete output when the reader closes the pipe early', async () => {
    const { stdout, stderr, exitCode } = await runThroughPipe(['data', 'tables', '--verbose'],
      { TV_TEST_CELLS: '64', TV_TEST_CELL_LENGTH: '40000' }, { closeAfterBytes: 1 });
    assert.equal(exitCode, 1);
    assert.ok(stdout.length < 64 * 40000);
    assert.ok(stderr.includes('Output write failed'), stderr);
  });
});
