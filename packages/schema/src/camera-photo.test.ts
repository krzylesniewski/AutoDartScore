import { describe, expect, it } from 'vitest';
import {
  CameraActiveMatch,
  CameraPhoto,
  CameraPhotoSummary,
  MAX_CAMERA_PHOTO_BYTES,
  MAX_CAMERA_PHOTO_SIDE,
  UploadCameraPhotoRequest,
} from './index.js';

const calibration = {
  imageWidth: 1024,
  imageHeight: 576,
  points: [
    { x: 512, y: 40 },
    { x: 900, y: 288 },
    { x: 512, y: 540 },
    { x: 124, y: 288 },
  ],
};

const valid = {
  photoId: '4b8e7a61-2c0f-4f5e-9d1a-6c3b2a1f0e9d',
  matchId: 'm1',
  legIndex: 1,
  series: 7,
  dart: 2,
  takenAt: '2026-12-01T18:30:12.345Z',
  calibration,
  image: '/9j/2wBDAA==',
};

describe('UploadCameraPhotoRequest', () => {
  it('accepts a valid body', () => {
    expect(UploadCameraPhotoRequest.parse(valid)).toEqual(valid);
  });

  it('accepts dart 0 for the empty board, dart 3, leg 0 and series 1', () => {
    expect(UploadCameraPhotoRequest.safeParse({ ...valid, dart: 0 }).success).toBe(true);
    expect(UploadCameraPhotoRequest.safeParse({ ...valid, dart: 3 }).success).toBe(true);
    expect(UploadCameraPhotoRequest.safeParse({ ...valid, legIndex: 0, series: 1 }).success).toBe(true);
  });

  it.each([
    ['dart 4', { dart: 4 }],
    ['dart -1', { dart: -1 }],
    ['leg -1', { legIndex: -1 }],
    ['a fractional leg', { legIndex: 0.5 }],
    ['series 0', { series: 0 }],
    ['a body without the series', { series: undefined }],
    ['an empty match id', { matchId: '' }],
    ['a photo id that is not a UUID', { photoId: 'p1' }],
    ['a non-base64 image', { image: 'not base64!' }],
  ])('rejects %s', (_, change) => {
    expect(UploadCameraPhotoRequest.safeParse({ ...valid, ...change }).success).toBe(false);
  });

  it('accepts the longest image and rejects a longer one', () => {
    const longest = Math.ceil(MAX_CAMERA_PHOTO_BYTES / 3) * 4;
    expect(UploadCameraPhotoRequest.safeParse({ ...valid, image: 'A'.repeat(longest) }).success).toBe(true);
    expect(UploadCameraPhotoRequest.safeParse({ ...valid, image: 'A'.repeat(longest + 4) }).success).toBe(false);
  });

  it('accepts a crop of exactly the largest side', () => {
    const square = { ...calibration, imageWidth: MAX_CAMERA_PHOTO_SIDE, imageHeight: MAX_CAMERA_PHOTO_SIDE };
    expect(UploadCameraPhotoRequest.safeParse({ ...valid, calibration: square }).success).toBe(true);
  });

  it.each([
    ['wider', { imageWidth: MAX_CAMERA_PHOTO_SIDE + 1 }],
    ['taller', { imageHeight: MAX_CAMERA_PHOTO_SIDE + 1 }],
  ])('rejects a calibration %s than the largest side with an error on calibration', (_, size) => {
    const result = UploadCameraPhotoRequest.safeParse({ ...valid, calibration: { ...calibration, ...size } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['calibration']);
  });
});

describe('camera photo responses', () => {
  it('parses a stored photo', () => {
    const photo = {
      id: valid.photoId,
      cameraId: '0123456789abcdef',
      matchId: 'm1',
      legIndex: 1,
      series: 7,
      dart: 2,
      takenAt: valid.takenAt,
      receivedAt: '2026-12-01T18:30:13.000Z',
      bytes: 12345,
    };
    expect(CameraPhoto.parse(photo)).toEqual(photo);
  });

  it('parses an active match and no active match', () => {
    const active = { match: { id: 'm1', legIndex: 2 } };
    expect(CameraActiveMatch.parse(active)).toEqual(active);
    expect(CameraActiveMatch.parse({ match: null })).toEqual({ match: null });
    expect(CameraActiveMatch.safeParse({ match: { id: 'm1', legIndex: -1 } }).success).toBe(false);
    expect(CameraActiveMatch.safeParse({ match: { id: 'm1' } }).success).toBe(false);
  });

  it('parses a summary', () => {
    expect(CameraPhotoSummary.parse({ photos: 3, labelled: 2, bytes: 900 })).toEqual({ photos: 3, labelled: 2, bytes: 900 });
    expect(CameraPhotoSummary.safeParse({ photos: -1, labelled: 0, bytes: 0 }).success).toBe(false);
  });
});
