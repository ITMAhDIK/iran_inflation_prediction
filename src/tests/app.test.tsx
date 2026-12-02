import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import App from '../App';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = window.matchMedia ?? ((() => ({ matches: false })) as unknown as typeof window.matchMedia);
});
afterEach(cleanup);

const rows = () => document.querySelectorAll('.rows .row');
const eqNum = () => document.querySelector('.eq-num')!.textContent;
const eqValues = () => Array.from(document.querySelectorAll('.eq-btn .eq-val')).map((n) => n.textContent);
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const pick = (v: string) => {
  const group = screen.getByRole('radiogroup', { name: /Solve for/ });
  fireEvent.click(within(group).getByRole('radio', { name: new RegExp(`^${v}`) }));
};

describe('App', () => {
  it('starts with P unknown, three rows, correct equation', () => {
    render(<App />);
    expect(rows()).toHaveLength(3);
    expect(eqNum()).toBe('+0.00% × +0.00% = +0.00% × +0.00%');
    expect(eqValues()).toEqual(['$1.5K', '2.5', '3', '1,250']);
    expect(document.getElementById('row-P')).toBeNull();
  });

  it('full workflow: slider, range, value edits, unknown switch', () => {
    render(<App />);
    fireEvent.change(input('min-M'), { target: { value: '1000' } });
    fireEvent.change(input('max-M'), { target: { value: '2000' } });
    fireEvent.change(document.getElementById('slider-M')!, { target: { value: '2000' } });
    expect(eqNum()).toBe('+33.33% × +0.00% = +33.33% × +0.00%');
    expect(eqValues()).toEqual(['$2K', '2.5', '4', '1,250']);
    fireEvent.change(input('val-V'), { target: { value: '5' } });
    fireEvent.change(input('val-Y'), { target: { value: '1000' } });
    expect(eqNum()).toBe('+33.33% × +100.00% = +233.33% × −20.00%');
    expect(eqValues()).toEqual(['$2K', '5', '10', '1,000']);

    pick('M');
    expect(rows()).toHaveLength(3);
    expect(document.getElementById('row-M')).toBeNull();
    expect(eqNum()).toBe('+33.33% × +100.00% = +233.33% × −20.00%');
    expect(input('val-P').value).toBe('10');

    pick('P'); // M's range survived the round trip
    expect(input('min-M').value).toBe('1000');
    expect(input('max-M').value).toBe('2000');
  });

  it('rejects invalid ranges with feedback and keeps state', () => {
    render(<App />);
    fireEvent.change(input('min-M'), { target: { value: '5000' } });
    expect(screen.getAllByRole('alert')[0].textContent).toMatch(/less than/i);
    fireEvent.change(input('max-V'), { target: { value: 'abc' } });
    expect(document.getElementById('row-V')!.textContent).toMatch(/not a valid number/i);
    fireEvent.blur(input('min-M'));
    expect(input('min-M').value).toBe('500');
  });

  it('shows a clear error state on division by zero', () => {
    render(<App />);
    fireEvent.change(input('min-Y'), { target: { value: '0' } });
    fireEvent.change(input('val-Y'), { target: { value: '0' } });
    const res = document.getElementById('result')!;
    expect(res.textContent).toMatch(/Cannot calculate/);
    expect(res.textContent).toMatch(/Division by zero/);
    expect(eqNum()).toContain('?');
  });

  it('tooltip content and click navigation for independent and unknown variables', () => {
    render(<App />);
    const tipM = document.getElementById('tip-M')!;
    expect(tipM.textContent).toMatch(/Minimum: \$500/);
    expect(tipM.textContent).toMatch(/Independent variable/);
    expect(document.getElementById('tip-P')!.textContent).toMatch(/P = \(M × V\) ÷ Y/);

    fireEvent.click(screen.getByRole('button', { name: /^Money Supply/ }));
    expect(document.activeElement?.id).toBe('slider-M');
    expect(document.getElementById('row-M')!.className).toContain('flash');
    fireEvent.click(screen.getByRole('button', { name: /^Price Level/ }));
    expect(document.getElementById('result')!.className).toContain('flash');
  });

  it('works for every unknown', () => {
    render(<App />);
    for (const u of ['M', 'V', 'P', 'Y']) {
      pick(u);
      expect(rows()).toHaveLength(3);
      expect(within(document.getElementById('result')!).getByText(/identity balances/)).toBeTruthy();
    }
  });

  describe('output mode', () => {
    const clickMode = (label: string) => {
      const group = screen.getByRole('radiogroup', { name: /Output mode/ });
      fireEvent.click(within(group).getByRole('radio', { name: new RegExp(`^${label}$`) }));
    };

    it('defaults to absolute numeric mode', () => {
      render(<App />);
      expect(screen.getByRole('radio', { name: /^Absolute Numbers$/ }).getAttribute('aria-checked')).toBe('true');
      expect(screen.getByRole('radio', { name: /^Percentage Changes$/ }).getAttribute('aria-checked')).toBe('false');
      expect(eqNum()).toBe('+0.00% × +0.00% = +0.00% × +0.00%');
    });

    it('switches all outputs to percentage change from baseline and back', () => {
      render(<App />);
      // Move M away from its baseline so the percentage is non-zero.
      fireEvent.change(input('val-M'), { target: { value: '3000' } });
      expect(eqNum()).toBe('+100.00% × +0.00% = +100.00% × +0.00%');

      clickMode('Percentage Changes');
      expect(screen.getByRole('radio', { name: /^Percentage Changes$/ }).getAttribute('aria-checked')).toBe('true');
      // M: 3000 vs baseline 1500 → +100%. P: 6 vs baseline 3 → +100%. V and Y unchanged → +0%.
      expect(eqNum()).toBe('$3K × 2.5 = 6 × 1,250');
      expect(eqValues()).toEqual(['+100.00%', '+0.00%', '+100.00%', '+0.00%']);

      clickMode('Absolute Numbers');
      expect(eqNum()).toBe('+100.00% × +0.00% = +100.00% × +0.00%');
      expect(eqValues()).toEqual(['$3K', '2.5', '6', '1,250']);
    });

    it('keeps the selected mode while switching the unknown', () => {
      render(<App />);
      clickMode('Percentage Changes');
      expect(eqNum()).toBe('$1.5K × 2.5 = 3 × 1,250');
      expect(input('val-M').value).toBe('0');
      pick('M');
      expect(document.getElementById('result')!.textContent).toMatch(/%/);
    });


    it('edits percentage values and slider in percentage units while preserving absolute state', () => {
      render(<App />);
      clickMode('Percentage Changes');
      expect(input('val-M').value).toBe('0');
      expect(input('min-M').value).toBeCloseTo(-66.6666666667, 6);
      expect(input('max-M').value).toBe('100');
      expect(input('slider-M').value).toBe('0');

      fireEvent.change(input('val-M'), { target: { value: '50' } });
      expect(input('val-M').value).toBe('50');
      expect(eqValues()[0]).toBe('+50.00%');
      expect(eqNum()).toBe('$2.25K × 2.5 = 4.5 × 1,250');

      fireEvent.change(input('min-M'), { target: { value: '-50' } });
      fireEvent.change(input('max-M'), { target: { value: '150' } });
      expect(input('min-M').value).toBe('-50');
      expect(input('max-M').value).toBe('150');
      expect(input('slider-M').min).toBe('-50');
      expect(input('slider-M').max).toBe('150');
    });

    it('shows no percentage sign in absolute mode and percentage signs in percentage mode', () => {
      render(<App />);
      expect(eqNum()).toContain('%');
      expect(eqValues().every((v) => !v?.includes('%'))).toBe(true);
      clickMode('Percentage Changes');
      expect(eqNum()).not.toContain('%');
      expect(eqValues().every((v) => v?.includes('%'))).toBe(true);
      clickMode('Absolute Numbers');
      expect(eqNum()).toContain('%');
    });
  });
});
