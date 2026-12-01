export interface CapturedImage {
  url: string;
  width: number;
  height: number;
}

// Pełna klatka kamery (videoWidth × videoHeight), bez przycięcia z podglądu. Kalibracja i zdjęcia lotek liczą się w tej przestrzeni.
export function captureVideoFrame(video: HTMLVideoElement): Promise<CapturedImage> {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (width === 0 || height === 0) {
    return Promise.reject(new Error('The video has no frame yet'));
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) {
    return Promise.reject(new Error('No 2D canvas context'));
  }
  context.drawImage(video, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('The frame could not be encoded'));
        return;
      }
      resolve({ url: URL.createObjectURL(blob), width, height });
    }, 'image/jpeg');
  });
}
