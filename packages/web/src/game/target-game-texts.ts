// Teksty ekranu gry, którymi różnią się Snajper i Finisher. label to etykieta celu, a failed i tries to liczby prób.
export interface TargetGameTexts {
  readonly title: string;
  readonly reorderUnavailable: string;
  readonly reorderHint: string;
  readonly targets: string;
  queueTitle(label: string): string;
  queueClosed(label: string): string;
  queueThrowing(failed: number): string; // od jednej nieudanej próby
  readonly totalsTitle: string;
  totalLabel(label: string): string;
  targetNumber(number: number, total: number): string;
  untilClosed(label: string): string;
  nextTarget(label: string): string;
  readonly counter: string;
  rowTitle(label: string, failed: number): string;
  hiddenTries(count: number): string;
  failedTry(number: number): string;
  nextTry(number: number): string;
  readonly failure: string;
  success(label: string): string;
  readonly skip: string;
  skipTitle(label: string): string;
  skipText(name: string, failed: number): string;
  readonly skipConfirm: string;
}

// Teksty ekranu końca gry.
export interface TargetGameEndTexts {
  readonly label: string;
  soloTitle(name: string, tries: number): string;
  allClosed(tries: number, targets: number): string;
  tie(tries: number, targets: number): string;
  partlyClosed(closed: number, targets: number, tries: number): string;
  readonly best: string;
  readonly legend: string;
  readonly fastest: string;
  fastestValue(name: string, label: string, tries: number): string;
  readonly hardest: string;
  hardestValue(label: string, average: string): string;
  readonly totalTries: string;
  readonly rematch: string;
}
