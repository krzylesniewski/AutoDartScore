// Generuje klipy głosu przez ElevenLabs. Plik, który już istnieje, jest pomijany, więc kredyty idą tylko raz.
// Użycie: VOICE=pl-m|pl-f|en-m|en-f|all node spikes/voice/generate.mjs [sample|all|comments|sniper|checkouts|required|finisher] [--dry-run]
// Klipy trafiają do spikes/voice/out/<model>/<głos>/, skąd przenosi się je do packages/web/public/audio/<głos>/.
// Zmienne: VOICE (domyślnie pl-m), MODEL_ID (domyślnie eleven_v4), VOICE_ID (nadpisuje głos ElevenLabs, tylko dla jednego VOICE),
// ONLY (lista plików po przecinku, na przykład scores/180.mp3,events/bust_1.mp3).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { languageOf, linesFor, VOICES } from './lines.mjs';

// Głos lektora → głos ElevenLabs:
// pl-m Adam, pl-f Aleksandra, en-m British Podcaster, en-f Amelia (wybór autora 2026-12-03).
const ELEVENLABS_VOICES = {
  'pl-m': 'hIssydxXZ1WuDorjx6Ic', // Adam
  'pl-f': '8EWWaNTDrqObI22Gvo1q', // Aleksandra - Urgent and Inviting
  'en-m': 'UalXHhfqFg6JugnheN0j', // British Podcaster
  'en-f': 'ZF6FPAbjXT4488VcRRnw', // Amelia
};

const here = dirname(fileURLToPath(import.meta.url));
const MODEL_ID = process.env.MODEL_ID ?? 'eleven_v4';
const requested = process.env.VOICE ?? 'pl-m';
const voices = requested === 'all' ? VOICES : [requested];
if (!voices.every((voice) => VOICES.includes(voice))) {
  console.error(`Nieznany VOICE=${requested}. Dozwolone: ${VOICES.join(', ')} albo all.`);
  process.exit(1);
}
if (process.env.VOICE_ID && voices.length > 1) {
  console.error('VOICE_ID działa tylko z jednym VOICE.');
  process.exit(1);
}
const setName = ['all', 'comments', 'sniper', 'checkouts', 'required', 'finisher'].includes(process.argv[2]) ? process.argv[2] : 'sample';
const only = process.env.ONLY?.split(',');
const dryRun = process.argv.includes('--dry-run');

function apiKey() {
  const env = readFileSync(join(here, '..', '..', '.env'), 'utf8');
  const line = env.split('\n').find((entry) => entry.startsWith('11_LABS='));
  if (!line) throw new Error('Brak 11_LABS w .env');
  return line.slice('11_LABS='.length).trim().replace(/^["']|["']$/g, '');
}

function plan(voice) {
  const outDir = join(here, 'out', MODEL_ID, voice);
  const set = linesFor(voice, setName).filter((line) => !only || only.includes(line.file));
  const todo = set.filter((line) => !existsSync(join(outDir, line.file)));
  const chars = todo.reduce((sum, line) => sum + line.text.length, 0);
  return { voice, outDir, set, todo, chars };
}

const plans = voices.map(plan);
for (const { voice, set, todo, chars } of plans) {
  console.log(`${voice} (${MODEL_ID}, ${setName}): do wygenerowania ${todo.length} z ${set.length} klipów, ${chars} znaków.`);
}
if (plans.length > 1) {
  const clips = plans.reduce((sum, entry) => sum + entry.todo.length, 0);
  const chars = plans.reduce((sum, entry) => sum + entry.chars, 0);
  console.log(`Razem: ${clips} klipów, ${chars} znaków.`);
}
if (dryRun) process.exit(0);

const key = apiKey();
let used = 0;
for (const { voice, outDir, todo } of plans) {
  const voiceId = process.env.VOICE_ID ?? ELEVENLABS_VOICES[voice];
  for (const line of todo) {
    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        text: line.text,
        model_id: MODEL_ID,
        language_code: languageOf(voice),
        voice_settings: { stability: 0.5 },
      }),
    });
    if (!response.ok) {
      console.error(`${voice}/${line.file}: ${response.status} ${await response.text()}`);
      process.exit(1);
    }
    const target = join(outDir, line.file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, Buffer.from(await response.arrayBuffer()));
    used += Number(response.headers.get('x-character-count') ?? line.text.length);
    console.log(`${voice}/${line.file}  "${line.text}"`);
  }
}
console.log(`Gotowe. Zużyte znaki: ${used}.`);
