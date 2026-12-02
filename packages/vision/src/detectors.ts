import { baselineDetector } from './baseline-detector.js';
import type { Detector } from './detector.js';
import { tipDetector } from './tip-detector.js';

export const DETECTORS: Readonly<Record<string, Detector>> = { baseline: baselineDetector, tip: tipDetector };
