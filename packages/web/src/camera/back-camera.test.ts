import { describe, expect, it } from 'vitest';
import { pickMainBackCamera, type VideoDevice } from './back-camera';

function video(deviceId: string, label: string): VideoDevice {
  return { kind: 'videoinput', deviceId, label };
}

describe('pickMainBackCamera', () => {
  it('picks Back Camera over the ultra-wide, telephoto and multi-lens cameras', () => {
    const devices = [
      video('front', 'Front Camera'),
      video('ultra', 'Back Ultra Wide Camera'),
      video('dual', 'Back Dual Wide Camera'),
      video('triple', 'Back Triple Camera'),
      video('tele', 'Back Telephoto Camera'),
      video('main', 'Back Camera'),
    ];
    expect(pickMainBackCamera(devices)).toBe('main');
  });

  it('picks the Polish labels, ignoring case', () => {
    expect(pickMainBackCamera([video('ultra', 'Tylny aparat ultraszerokokątny'), video('main', 'TYLNY APARAT')])).toBe('main');
    expect(pickMainBackCamera([video('dual', 'Podwójny tylny aparat'), video('main', 'Tylna kamera')])).toBe('main');
  });

  it('falls back to another back label without a different lens', () => {
    expect(pickMainBackCamera([video('tele', 'Tylny aparat z teleobiektywem'), video('back', 'Kamera tylna 0, facing back')])).toBe('back');
  });

  it('returns null when only ultra-wide and telephoto cameras are listed', () => {
    expect(pickMainBackCamera([video('ultra', 'Back Ultra Wide Camera'), video('tele', 'Back Telephoto Camera')])).toBeNull();
  });

  it('returns null for empty labels before permission', () => {
    expect(pickMainBackCamera([video('a', ''), video('b', '')])).toBeNull();
  });

  it('returns null for a front camera only', () => {
    expect(pickMainBackCamera([video('front', 'Front Camera'), video('przod', 'Przedni aparat')])).toBeNull();
  });

  it('ignores devices that are not video inputs', () => {
    expect(pickMainBackCamera([{ kind: 'audioinput', deviceId: 'mic', label: 'Back Camera' }])).toBeNull();
  });
});
