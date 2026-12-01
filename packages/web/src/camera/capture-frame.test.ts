import { describe, expect, it } from 'vitest';
import { captureVideoFrame } from './capture-frame';

describe('captureVideoFrame', () => {
  it('rejects a video without a frame', async () => {
    const video = document.createElement('video');
    expect(video.videoWidth).toBe(0);
    await expect(captureVideoFrame(video)).rejects.toThrow('The video has no frame yet');
  });

  it('rejects when the browser gives no 2D context', async () => {
    const video = document.createElement('video');
    Object.defineProperty(video, 'videoWidth', { value: 1920 });
    Object.defineProperty(video, 'videoHeight', { value: 1080 });
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof getContext;
    try {
      await expect(captureVideoFrame(video)).rejects.toThrow('No 2D canvas context');
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext;
    }
  });
});
