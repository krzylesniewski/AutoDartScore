import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CameraSetupDrawing } from './CameraSetupDrawing';

describe('CameraSetupDrawing', () => {
  it('is a named image with every label as text', () => {
    render(<CameraSetupDrawing />);
    const drawing = screen.getByRole('img', {
      name: 'Widok z góry: tarcza na ścianie, telefon z boku tarczy około 1 m od ściany, obrócony o około 45° w stronę tarczy, linia rzutu 2,37 m od ściany.',
    });
    const labels = Array.from(drawing.querySelectorAll('text')).map((text) => text.textContent);
    expect(labels).toEqual(expect.arrayContaining(['ściana', 'tarcza', 'ok. 1 m', '45°', 'linia rzutu 2,37 m']));
  });

  it('colours the drawing with theme tokens only', () => {
    render(<CameraSetupDrawing />);
    const drawing = screen.getByRole('img');
    for (const element of Array.from(drawing.querySelectorAll('*'))) {
      expect(element.getAttribute('fill') ?? 'none').toBe('none');
      expect(element.getAttribute('stroke')).toBeNull();
    }
  });
});
