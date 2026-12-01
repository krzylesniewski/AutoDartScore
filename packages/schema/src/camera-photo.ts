import { z } from 'zod';
import { CameraCalibration } from './camera.js';

export const MAX_CAMERA_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_CAMERA_PHOTO_SIDE = 1024;

// 0 to pusta tarcza na początku serii, 1-3 to kolejne wbite lotki.
export const CameraPhotoDart = z.int().min(0).max(3);
export type CameraPhotoDart = z.infer<typeof CameraPhotoDart>;

// Seria to pusta tarcza i lotki do następnego wyjęcia. Telefon numeruje serie od 1 w każdym legu.
// calibration jest w pikselach przesłanego wycinka, a nie całej klatki kamery.
export const UploadCameraPhotoRequest = z
  .object({
    photoId: z.uuid(),
    matchId: z.string().min(1),
    legIndex: z.int().min(0),
    series: z.int().min(1),
    dart: CameraPhotoDart,
    takenAt: z.iso.datetime(),
    calibration: CameraCalibration,
    image: z.base64().max(Math.ceil(MAX_CAMERA_PHOTO_BYTES / 3) * 4),
  })
  .refine(({ calibration }) => calibration.imageWidth <= MAX_CAMERA_PHOTO_SIDE && calibration.imageHeight <= MAX_CAMERA_PHOTO_SIDE, {
    message: `Photo sides must not exceed ${MAX_CAMERA_PHOTO_SIDE} px`,
    path: ['calibration'],
  });
export type UploadCameraPhotoRequest = z.infer<typeof UploadCameraPhotoRequest>;

export const CameraPhoto = z.object({
  id: z.uuid(),
  cameraId: z.string().min(1),
  matchId: z.string().min(1),
  legIndex: z.int().min(0),
  series: z.int().min(1),
  dart: CameraPhotoDart,
  takenAt: z.iso.datetime(),
  receivedAt: z.iso.datetime(),
  bytes: z.int().min(0),
});
export type CameraPhoto = z.infer<typeof CameraPhoto>;

// legIndex to bieżący leg gry, od 0. Zabawa i trening Solo 501 mają jeden leg.
export const CameraActiveMatch = z.object({
  match: z.object({ id: z.string().min(1), legIndex: z.int().min(0) }).nullable(),
});
export type CameraActiveMatch = z.infer<typeof CameraActiveMatch>;

// labelled to liczba zdjęć lotek z etykietą rzutki, czyli zdarzeń eksportu, gdy wszystkie ich pliki są na dysku.
export const CameraPhotoSummary = z.object({
  photos: z.int().min(0),
  labelled: z.int().min(0),
  bytes: z.int().min(0),
});
export type CameraPhotoSummary = z.infer<typeof CameraPhotoSummary>;
