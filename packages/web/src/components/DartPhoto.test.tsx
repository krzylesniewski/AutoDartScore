import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DartPhoto, dartPhotoViewBox } from './DartPhoto';

describe('dartPhotoViewBox', () => {
  it('centres a square of 2/5 of the shorter side on the tip', () => {
    expect(dartPhotoViewBox(1000, 800, { x: 500, y: 400 })).toBe('340 240 320 320');
  });

  it('moves the square inside the photo when the tip is near an edge', () => {
    expect(dartPhotoViewBox(1000, 800, { x: 10, y: 790 })).toBe('0 480 320 320');
    expect(dartPhotoViewBox(1000, 800, { x: 995, y: 5 })).toBe('680 0 320 320');
  });

  it('shows the whole photo without a tip', () => {
    expect(dartPhotoViewBox(748, 600)).toBe('0 0 748 600');
  });
});

describe('DartPhoto', () => {
  const photo = { url: 'blob:dart/1', width: 1000, height: 800 };

  it('is an image named after the dart with a hidden ring at the tip in the accent colour', () => {
    render(<DartPhoto photo={photo} tip={{ x: 500, y: 400 }} dartNumber={3} />);
    const svg = screen.getByRole('img', { name: 'Zdjęcie lotki 3 z kamery' });
    expect(svg.getAttribute('viewBox')).toBe('340 240 320 320');
    const image = svg.querySelector('image');
    expect([image?.getAttribute('href'), image?.getAttribute('width'), image?.getAttribute('height')]).toEqual([
      'blob:dart/1',
      '1000',
      '800',
    ]);
    const ring = svg.querySelector('circle');
    expect(ring?.getAttribute('aria-hidden')).toBe('true');
    expect([ring?.getAttribute('cx'), ring?.getAttribute('cy')]).toEqual(['500', '400']);
    expect(ring?.style.stroke).toBe('var(--color-accent)');
    expect(svg.getAttribute('class')).toContain('rounded-(--radius-card)');
  });

  it('shows the whole photo with no marker without a tip', () => {
    render(<DartPhoto photo={photo} dartNumber={1} />);
    const svg = screen.getByRole('img', { name: 'Zdjęcie lotki 1 z kamery' });
    expect(svg.getAttribute('viewBox')).toBe('0 0 1000 800');
    expect(svg.querySelector('circle')).toBeNull();
  });
});
