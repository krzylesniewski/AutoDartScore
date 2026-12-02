import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encode } from 'jpeg-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCalibrationEvalArgs, runCalibrationEvalCommand } from './calibration-eval.js';
import { DEFAULT_FIXTURES_DIR } from './eval-command.js';
import { renderBoardScene, SYNTHETIC_SCENES, type SyntheticScene } from './synthetic-board.js';

let dir: string;
let fixturesDir: string;

function scene(name: string): SyntheticScene {
  const found = SYNTHETIC_SCENES.find((item) => item.name === name);
  if (found === undefined) {
    throw new Error(`No scene ${name}`);
  }
  return found;
}

function jpeg(item: SyntheticScene): Buffer {
  const { frame } = renderBoardScene(item);
  return encode({ data: Buffer.from(frame.data), width: frame.width, height: frame.height }, 95).data;
}

function silent(): { lines: string[]; log(line: string): void } {
  const lines: string[] = [];
  return { lines, log: (line) => lines.push(line) };
}

// Sesja „stand-a”: dwa zdjęcia tej samej tarczy z innym szumem. Sesja „stand-b/empty”: ta sama kamera bez tarczy.
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'autoscore-calibration-'));
  fixturesDir = join(dir, 'phone-calibration');
  const board = scene('clean-45-left-roll0');
  const standA = join(fixturesDir, 'stand-a');
  const standB = join(fixturesDir, 'stand-b', 'empty');
  await mkdir(standA, { recursive: true });
  await mkdir(standB, { recursive: true });
  await writeFile(join(fixturesDir, 'README.md'), '# notes');
  await writeFile(join(standA, 'calibration.json'), JSON.stringify(renderBoardScene(board).calibration));
  await writeFile(join(standA, 'IMG_0001.jpg'), jpeg(board));
  await writeFile(join(standA, 'IMG_0002.jpg'), jpeg({ ...board, noise: 6, seed: 9 }));
  await writeFile(join(standB, 'calibration.json'), JSON.stringify(renderBoardScene(board).calibration));
  await writeFile(join(standB, 'IMG_0003.jpg'), jpeg({ ...board, board: false }));
}, 60_000);

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('parseCalibrationEvalArgs', () => {
  it('defaults to fixtures/phone-calibration without --synthetic or --json', () => {
    expect(parseCalibrationEvalArgs([])).toEqual({
      synthetic: false,
      fixturesDir: join(DEFAULT_FIXTURES_DIR, 'phone-calibration'),
      jsonPath: null,
    });
  });

  it('rejects unknown options', () => {
    expect(() => parseCalibrationEvalArgs(['--detector', 'x'])).toThrow();
  });
});

describe('runCalibrationEvalCommand', () => {
  it('evaluates every *.jpg next to a calibration.json and writes the same JSON twice', async () => {
    const first = join(dir, 'first.json');
    const second = join(dir, 'second.json');
    const out = silent();
    const report = await runCalibrationEvalCommand(['--fixtures', fixturesDir, '--json', first], out);
    await runCalibrationEvalCommand(['--fixtures', fixturesDir, '--json', second], silent());

    expect(report.source).toBe('fixtures');
    expect(report.groups.map(({ group, found, total, wrongTwenty }) => ({ group, found, total, wrongTwenty }))).toEqual([
      { group: 'stand-a', found: 2, total: 2, wrongTwenty: 0 },
      { group: 'stand-b/empty', found: 0, total: 1, wrongTwenty: 0 },
    ]);
    expect(report.cases.map((item) => item.name)).toEqual(['stand-a/IMG_0001.jpg', 'stand-a/IMG_0002.jpg', 'stand-b/empty/IMG_0003.jpg']);
    const [standA] = report.groups;
    expect(standA?.maxMm).toBeLessThanOrEqual(3);
    expect(report.cases[2]).toEqual({
      name: 'stand-b/empty/IMG_0003.jpg',
      group: 'stand-b/empty',
      found: false,
      wrongTwenty: null,
      meanMm: null,
      maxMm: null,
    });

    const json = await readFile(first, 'utf8');
    expect(json).toBe(await readFile(second, 'utf8'));
    expect(json).not.toContain(dir);
    expect(out.lines.join('\n')).toContain('stand-a | 2/2 | 0 |');
  }, 30_000);

  it('fails with Cannot read for a missing directory', async () => {
    await expect(runCalibrationEvalCommand(['--fixtures', join(dir, 'missing', 'phone-calibration')], silent())).rejects.toThrow(
      /^Cannot read calibration photos directory .*phone-calibration/,
    );
  });

  it('fails for a directory without cases', async () => {
    const empty = join(dir, 'empty');
    await mkdir(join(empty, 'only-photos'), { recursive: true });
    await writeFile(join(empty, 'only-photos', 'IMG_0001.jpg'), Buffer.alloc(0));
    await expect(runCalibrationEvalCommand(['--fixtures', empty], silent())).rejects.toThrow(/^No calibration photos in /);
  });

  it('names a JPEG whose size differs from its calibration.json', async () => {
    const mismatch = join(dir, 'mismatch');
    await mkdir(join(mismatch, 'stand'), { recursive: true });
    const { calibration } = renderBoardScene(scene('clean-45-left-roll0'));
    await writeFile(join(mismatch, 'stand', 'calibration.json'), JSON.stringify(calibration));
    await writeFile(join(mismatch, 'stand', 'small.jpg'), encode({ data: Buffer.alloc(32 * 16 * 4, 90), width: 32, height: 16 }, 90).data);
    await expect(runCalibrationEvalCommand(['--fixtures', mismatch], silent())).rejects.toThrow(
      'stand/small.jpg: the photo is 32x16, but calibration.json is for 960x540',
    );
  });

  it('prints the group totals for --synthetic', async () => {
    const scenes = ['clean-40-right-roll0', 'degraded-dim-left', 'no-board-wall', 'partial-corner'].map(scene);
    const out = silent();
    const report = await runCalibrationEvalCommand(['--synthetic'], out, scenes);
    expect(report.source).toBe('synthetic');
    expect(report.groups.map(({ group, found, total }) => `${group} ${found}/${total}`)).toEqual([
      'clean 1/1',
      'degraded 1/1',
      'no_board 0/1',
      'partial 0/1',
    ]);
    const text = out.lines.join('\n');
    expect(text).toContain('Grupa | Znalezione | Złe 20 | Średni błąd (mm) | Najgorszy błąd (mm)');
    expect(text).toContain('clean | 1/1 | 0 |');
    expect(text).toContain('no_board | 0/1 | 0 | – | –');
  }, 30_000);
});
