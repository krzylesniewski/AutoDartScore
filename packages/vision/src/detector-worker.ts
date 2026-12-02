// Wejście Web Workera z detektorem tip. Strona tworzy go przez new Worker(url, { type: 'module' }).
import { attachDetectorWorker } from './detector-worker-protocol.js';

attachDetectorWorker(self);
