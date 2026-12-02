import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { CameraCalibration } from '@autoscore/schema';
import { BOARD_SEGMENTS } from './board.js';
import { detectBoard, type BoardDetection } from './board-detection.js';
import { calibrationErrorMm, rotateCalibration } from './calibration-geometry.js';
import { DEFAULT_FIXTURES_DIR } from './eval-command.js';
import type { Frame } from './frame.js';
import { readJpegFrame } from './jpeg-frame.js';
import { renderBoardScene, SYNTHETIC_SCENES, type SyntheticScene } from './synthetic-board.js';

export const CALIBRATION_FILE = 'calibration.json';
export const DEFAULT_CALIBRATION_FIXTURES_DIR = join(DEFAULT_FIXTURES_DIR, 'phone-calibration');

export interface CalibrationCase {
  readonly name: string;
  readonly group: string;
  load(): Promise<LoadedCase>;
}

export interface LoadedCase {
  readonly frame: Frame;
  // null: w kadrze nie ma tarczy, więc poprawny wynik to jej brak.
  readonly reference: CameraCalibration | null;
}

export interface CalibrationCaseResult {
  readonly name: string;
  readonly group: string;
  readonly found: boolean;
  // null, gdy nie ma czego porównać: brak wyniku albo brak wzorca.
  readonly wrongTwenty: boolean | null;
  readonly meanMm: number | null;
  readonly maxMm: number | null;
}

export interface CalibrationGroupTotals {
  readonly group: string;
  readonly found: number;
  readonly total: number;
  readonly wrongTwenty: number;
  // Średnia ze średnich błędów i najgorszy błąd wśród znalezionych z wzorcem.
  readonly meanMm: number | null;
  readonly maxMm: number | null;
}

export interface CalibrationReport {
  readonly source: 'synthetic' | 'fixtures';
  readonly groups: CalibrationGroupTotals[];
  readonly cases: CalibrationCaseResult[];
}

export interface CalibrationEvalOptions {
  readonly synthetic: boolean;
  readonly fixturesDir: string;
  readonly jsonPath: string | null;
}

export function parseCalibrationEvalArgs(argv: readonly string[]): CalibrationEvalOptions {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      fixtures: { type: 'string' },
      synthetic: { type: 'boolean' },
      json: { type: 'string' },
    },
  });
  return {
    synthetic: values.synthetic ?? false,
    fixturesDir: values.fixtures === undefined ? DEFAULT_CALIBRATION_FIXTURES_DIR : resolve(values.fixtures),
    jsonPath: values.json === undefined ? null : resolve(values.json),
  };
}

// Błędne i nieznalezione detekcje nie są błędem komendy. Błąd oznacza, że ewaluacja się nie odbyła.
export async function runCalibrationEvalCommand(
  argv: readonly string[],
  out: { log(line: string): void },
  scenes: readonly SyntheticScene[] = SYNTHETIC_SCENES,
): Promise<CalibrationReport> {
  const options = parseCalibrationEvalArgs(argv);
  const cases = options.synthetic ? syntheticCases(scenes) : await loadCalibrationCases(options.fixturesDir);
  const report = await evaluateCalibration(cases, options.synthetic ? 'synthetic' : 'fixtures');
  out.log(formatCalibrationReport(report));
  if (options.jsonPath !== null) {
    await writeFile(options.jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    out.log(`Raport JSON: ${options.jsonPath}`);
  }
  return report;
}

export function syntheticCases(scenes: readonly SyntheticScene[] = SYNTHETIC_SCENES): CalibrationCase[] {
  return scenes.map((scene) => ({
    name: scene.name,
    group: scene.group,
    load: () => {
      const { frame, calibration } = renderBoardScene(scene);
      return Promise.resolve({ frame, reference: scene.board === false ? null : calibration });
    },
  }));
}

// Każdy katalog z calibration.json to grupa, a każdy *.jpg bezpośrednio w nim to jeden przypadek. Kolejność alfabetyczna.
export async function loadCalibrationCases(root: string): Promise<CalibrationCase[]> {
  let entries: string[];
  try {
    entries = (await readdir(root, { recursive: true })).map(String);
  } catch (error) {
    throw new Error(`Cannot read calibration photos directory ${root}: ${errorMessage(error)}`, { cause: error });
  }
  const files = entries.map((entry) => entry.split(sep).join('/')).sort();
  const groups = files.filter((file) => file === CALIBRATION_FILE || file.endsWith(`/${CALIBRATION_FILE}`)).map((file) => dirOf(file));
  const cases: CalibrationCase[] = [];
  for (const group of groups) {
    const reference = await readCalibration(join(root, group, CALIBRATION_FILE));
    for (const file of files) {
      if (dirOf(file) !== group || !/\.jpe?g$/i.test(file)) {
        continue;
      }
      const path = join(root, file);
      cases.push({
        name: file,
        group: group === '' ? '.' : group,
        load: async () => {
          // Jak tryb pliku: bez obrotu z EXIF, więc rozmiar musi się zgadzać co do piksela.
          const frame = await readJpegFrame(path);
          if (frame.width !== reference.imageWidth || frame.height !== reference.imageHeight) {
            throw new Error(
              `${file}: the photo is ${frame.width}x${frame.height}, but ${CALIBRATION_FILE} is for ${reference.imageWidth}x${reference.imageHeight}`,
            );
          }
          return { frame, reference };
        },
      });
    }
  }
  if (cases.length === 0) {
    throw new Error(`No calibration photos in ${root}: no directory has ${CALIBRATION_FILE} next to *.jpg files`);
  }
  return cases;
}

export async function evaluateCalibration(
  cases: readonly CalibrationCase[],
  source: CalibrationReport['source'],
): Promise<CalibrationReport> {
  const results: CalibrationCaseResult[] = [];
  for (const item of cases) {
    const { frame, reference } = await item.load();
    results.push(scoreCase(item, reference, detectBoard(frame)));
  }
  return { source, groups: groupTotals(results), cases: results };
}

function scoreCase(item: CalibrationCase, reference: CameraCalibration | null, detection: BoardDetection): CalibrationCaseResult {
  const { name, group } = item;
  if (detection.status !== 'found' || reference === null) {
    return { name, group, found: detection.status === 'found', wrongTwenty: null, meanMm: null, maxMm: null };
  }
  const error = calibrationErrorMm(reference, detection.calibration);
  let wrongTwenty = false;
  // Złe 20: kandydat obrócony o całe pola pasuje do wzorca lepiej niż bez obrotu.
  for (let segments = 1; segments < BOARD_SEGMENTS.length; segments += 1) {
    if (calibrationErrorMm(reference, rotateCalibration(detection.calibration, segments)).meanMm < error.meanMm) {
      wrongTwenty = true;
      break;
    }
  }
  return { name, group, found: true, wrongTwenty, meanMm: round(error.meanMm), maxMm: round(error.maxMm) };
}

function groupTotals(results: readonly CalibrationCaseResult[]): CalibrationGroupTotals[] {
  const names = [...new Set(results.map((result) => result.group))];
  return names.map((group) => {
    const members = results.filter((result) => result.group === group);
    const measured = members.filter((result) => result.meanMm !== null && result.maxMm !== null);
    return {
      group,
      found: members.filter((result) => result.found).length,
      total: members.length,
      wrongTwenty: members.filter((result) => result.wrongTwenty === true).length,
      meanMm: measured.length === 0 ? null : round(measured.reduce((sum, result) => sum + (result.meanMm ?? 0), 0) / measured.length),
      maxMm: measured.length === 0 ? null : Math.max(...measured.map((result) => result.maxMm ?? 0)),
    };
  });
}

export function formatCalibrationReport(report: CalibrationReport): string {
  const lines = [report.source === 'synthetic' ? 'Kalibracja automatyczna: obrazy syntetyczne' : 'Kalibracja automatyczna: zdjęcia'];
  lines.push('Grupa | Znalezione | Złe 20 | Średni błąd (mm) | Najgorszy błąd (mm)');
  for (const group of report.groups) {
    lines.push(
      `${group.group} | ${group.found}/${group.total} | ${group.wrongTwenty} | ${formatMm(group.meanMm)} | ${formatMm(group.maxMm)}`,
    );
  }
  lines.push('Przypadki:');
  for (const item of report.cases) {
    const outcome = item.found ? 'znaleziona' : 'nie znaleziona';
    const twenty = item.wrongTwenty === true ? ', złe 20' : '';
    const error = item.meanMm === null ? '' : `, średnio ${formatMm(item.meanMm)} mm, najwięcej ${formatMm(item.maxMm)} mm`;
    lines.push(`  ${item.name}: ${outcome}${twenty}${error}`);
  }
  return lines.join('\n');
}

async function readCalibration(path: string): Promise<CameraCalibration> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`Cannot read ${path}: ${errorMessage(error)}`, { cause: error });
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`Invalid JSON in ${path}: ${errorMessage(error)}`, { cause: error });
  }
  const parsed = CameraCalibration.safeParse(json);
  if (!parsed.success) {
    throw new Error(`Invalid ${path}: ${parsed.error.message}`);
  }
  return parsed.data;
}

function dirOf(file: string): string {
  const slash = file.lastIndexOf('/');
  return slash === -1 ? '' : file.slice(0, slash);
}

// Dwa miejsca po przecinku: raport JSON ma być identyczny między uruchomieniami i czytelny.
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatMm(value: number | null): string {
  return value === null ? '–' : value.toFixed(2);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
