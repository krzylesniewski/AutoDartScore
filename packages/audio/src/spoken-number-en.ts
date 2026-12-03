const MAX_TURN_TOTAL = 180;

const ONES = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const NO_SCORE = 'No score';

function belowHundred(value: number): string {
  if (value < 20) {
    return ONES[value] ?? '';
  }
  const tens = TENS[Math.floor(value / 10)] ?? '';
  const units = value % 10;
  return units === 0 ? tens : `${tens}-${ONES[units] ?? ''}`;
}

// Odczyt jak u callera PDC: „one hundred and twenty-eight”, „eighty-eight”, a zero to „No score”.
// Plik nie ma importów, więc skrypt nagrań w spikes/voice wczytuje go wprost.
export function spokenNumberEn(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value > MAX_TURN_TOTAL) {
    throw new RangeError(`Expected an integer from 0 to ${MAX_TURN_TOTAL}, got ${value}`);
  }
  if (value === 0) {
    return NO_SCORE;
  }
  if (value < 100) {
    return belowHundred(value);
  }
  const rest = value % 100;
  return rest === 0 ? 'one hundred' : `one hundred and ${belowHundred(rest)}`;
}
