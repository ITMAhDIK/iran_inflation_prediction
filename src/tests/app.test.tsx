import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import App from '../App';

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = window.matchMedia ?? ((() => ({ matches: false })) as unknown as typeof window.matchMedia);
});
afterEach(cleanup);

const rows = () => document.querySelectorAll('.rows .row');
const eqNum = () => document.querySelector('.eq-num')!.textContent;
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const pick = (v: string) => fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${v}`) }));

describe('App', () => {
  it('starts with P unknown, three rows, correct equation', () => {
    render(<App />);
    expect(rows()).toHaveLength(3);
    expect(eqNum()).toBe('1,500 × 2.5 = 3 × 1,250');
    expect(document.getElementById('row-P')).toBeNull();
  });

  it('full workflow: slider, range, value edits, unknown switch', () => {
    render(<App />);
    fireEvent.change(input('min-M'), { target: { value: '1000' } });
    fireEvent.change(input('max-M'), { target: { value: '2000' } });
    fireEvent.change(document.getElementById('slider-M')!, { target: { value: '2000' } });
    expect(eqNum()).toBe('2,000 × 2.5 = 4 × 1,250');
    fireEvent.change(input('val-V'), { target: { value: '5' } });
    fireEvent.change(input('val-Y'), { target: { value: '1000' } });
    expect(eqNum()).toBe('2,000 × 5 = 10 × 1,000');

    pick('M');
    expect(rows()).toHaveLength(3);
    expect(document.getElementById('row-M')).toBeNull();
    expect(eqNum()).toBe('2,000 × 5 = 10 × 1,000');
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
    expect(tipM.textContent).toMatch(/Minimum: 500/);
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
});
