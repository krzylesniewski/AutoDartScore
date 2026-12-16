import type { CheckoutTripleMiss } from '@autoscore/schema';
import { describe, expect, it } from 'vitest';
import { announcementFor, CHECKOUT_TRIPLE_MISS_CLIPS, EVENT_CLIPS, soundEffectFor } from './index.js';

const tripleMiss: CheckoutTripleMiss = { type: 'checkout_triple_miss', playerId: 'anna' };

describe('announcementFor with checkout_triple_miss', () => {
  it.each([
    ['pl', 'Potrójne pudło'],
    ['en', 'Triple miss'],
  ] as const)('says the %s text', (language, text) => {
    expect(announcementFor([tripleMiss], [], () => 0, { language })).toEqual({
      kind: 'checkout_triple_miss',
      parts: [{ text, clip: 'events/checkout_triple_miss_1.mp3' }],
    });
  });

  it('speaks Polish by default', () => {
    expect(announcementFor([tripleMiss], [], () => 0)?.parts[0].text).toBe('Potrójne pudło');
  });

  it.each([
    [0, 'events/checkout_triple_miss_1.mp3'],
    [0.49, 'events/checkout_triple_miss_1.mp3'],
    [0.5, 'events/checkout_triple_miss_2.mp3'],
    [0.99, 'events/checkout_triple_miss_2.mp3'],
  ])('picks the clip by random %f: %s', (value, clip) => {
    expect(announcementFor([tripleMiss], [], () => value)?.parts).toEqual([{ text: 'Potrójne pudło', clip }]);
  });

  it('drops the clip and keeps the text with sniperClips false', () => {
    for (const language of ['pl', 'en'] as const) {
      const text = language === 'pl' ? 'Potrójne pudło' : 'Triple miss';
      expect(announcementFor([tripleMiss], [], () => 0.99, { language, sniperClips: false })).toEqual({
        kind: 'checkout_triple_miss',
        parts: [{ text, clip: null }],
      });
    }
  });

  it('plays no sound effect', () => {
    expect(soundEffectFor([tripleMiss])).toBeNull();
  });

  it('keeps its clips out of the clips preloaded for every voice', () => {
    expect(CHECKOUT_TRIPLE_MISS_CLIPS).toEqual(['events/checkout_triple_miss_1.mp3', 'events/checkout_triple_miss_2.mp3']);
    for (const clip of CHECKOUT_TRIPLE_MISS_CLIPS) {
      expect(EVENT_CLIPS).not.toContain(clip);
    }
    expect(EVENT_CLIPS).toHaveLength(16);
  });
});
