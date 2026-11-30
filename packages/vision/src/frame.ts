export const FRAME_BYTES_PER_PIXEL = 4;

export interface Frame {
  readonly width: number;
  readonly height: number;
  // RGBA: 4 bajty na piksel, wiersze od lewego górnego rogu, bez wyrównania, długość width * height * 4.
  // Ten sam układ co ImageData.data, więc bufor z canvas staje się klatką bez kopiowania.
  readonly data: Uint8Array;
  // ms, ustawia źródło klatek.
  readonly timestamp: number;
}
