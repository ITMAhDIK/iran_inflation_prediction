import { describe, expect, it } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import App from '../../App';

describe('App rendering and mode selector', () => {
  afterEach(cleanup);

  it('renders the Quantity Theory page with the global mode selector', () => {
    render(<App />);
    expect(screen.getByRole('radiogroup', { name: /Output mode/ })).toBeDefined();
    expect(screen.getByRole('radio', { name: /^Absolute Numbers$/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText(/Quantity Theory \(MV = PY\)/)).toBeDefined();
  });

  it('switches to the Data Import tab and back', () => {
    render(<App />);
    fireEvent.click(screen.getByText(/Data Import/));
    expect(screen.getByText(/CSV Import/)).toBeDefined();
    fireEvent.click(screen.getByText(/Quantity Theory \(MV = PY\)/));
    expect(screen.queryByText(/CSV Import/)).toBeNull();
  });
});
