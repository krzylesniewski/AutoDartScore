import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ENTRY = join(import.meta.dirname, 'index.ts');
const ALLOWED = ['@autoscore/schema', 'zod'];
const NODE_ONLY = [
  'jpeg-frame.ts',
  'fixtures.ts',
  'eval-command.ts',
  'evaluation.ts',
  'run-evaluation.ts',
  'synthetic-scene.ts',
  'synthetic-board.ts',
  'calibration-eval.ts',
  'calibration-eval-cli.ts',
];
// Klauzula importu nie ma nawiasów okrągłych, = ani ;, więc wzorzec nie przeskoczy przez kod funkcji.
const SPECIFIER = /\b(?:import|export)\s+(?:type\s+)?(?:[^'";()=]*?\s+from\s+)?['"]([^'"]+)['"]/g;

function specifiers(source: string): string[] {
  return [...source.matchAll(SPECIFIER)].map(([, specifier]) => specifier ?? '');
}

// Uzupełnia tsconfig.browser.json: tsc przepuści paczkę bez typów Node, nawet gdy w środku sięga po Node.
function importGraph(entry: string): { files: Set<string>; external: Set<string> } {
  const files = new Set<string>();
  const external = new Set<string>();
  const queue = [entry];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (files.has(file)) {
      continue;
    }
    files.add(file);
    for (const specifier of specifiers(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) {
        queue.push(join(dirname(file), specifier.replace(/\.js$/, '.ts')));
      } else {
        external.add(specifier);
      }
    }
  }
  return { files, external };
}

describe('specifiers', () => {
  it('reads import, import type, export from and side-effect imports', () => {
    const source = [
      "import { a, b } from './a.js';",
      "import type { C } from '@scope/c';",
      'import {',
      '  d,',
      '  type E,',
      '} from "d";',
      "import * as f from 'node:fs';",
      "import 'side-effect';",
      "export * from './g.js';",
      "export type { H } from './h.js';",
      "export { i as j } from 'i';",
      'export function k(from: number): number {',
      '  return from;',
      '}',
      "const l = 'from';",
    ].join('\n');
    expect(specifiers(source)).toEqual(['./a.js', '@scope/c', 'd', 'node:fs', 'side-effect', './g.js', './h.js', 'i']);
  });
});

describe('browser entry', () => {
  const { files, external } = importGraph(ENTRY);
  const reached = [...files].map((file) => relative(import.meta.dirname, file)).sort();

  it('follows the re-exports and the imports behind them', () => {
    expect(reached).toEqual([
      'baseline-detector.ts',
      'board-crop.ts',
      'board-detection.ts',
      'board-overlay.ts',
      'board.ts',
      'calibration-geometry.ts',
      'calibration.ts',
      'change-mask.ts',
      'dart-watcher.ts',
      'detector-worker-protocol.ts',
      'detector.ts',
      'detectors.ts',
      'frame-resize.ts',
      'frame.ts',
      'homography.ts',
      'index.ts',
      'jpeg-size.ts',
      'lighting.ts',
      'tip-detector.ts',
    ]);
  });

  it('imports only @autoscore/schema and zod from outside the package', () => {
    expect([...external].filter((specifier) => !ALLOWED.includes(specifier))).toEqual([]);
    expect(external).toContain('@autoscore/schema');
  });

  it('does not reach the Node tools or the test scenes', () => {
    for (const file of NODE_ONLY) {
      expect(reached).not.toContain(file);
    }
  });
});

describe('detector worker entry', () => {
  const { files, external } = importGraph(join(import.meta.dirname, 'detector-worker.ts'));
  const reached = [...files].map((file) => relative(import.meta.dirname, file));

  it('imports only @autoscore/schema and zod from outside the package', () => {
    expect([...external].filter((specifier) => !ALLOWED.includes(specifier))).toEqual([]);
    expect(reached).toContain('tip-detector.ts');
  });

  it('does not reach the Node tools or the test scenes', () => {
    for (const file of NODE_ONLY) {
      expect(reached).not.toContain(file);
    }
  });
});
