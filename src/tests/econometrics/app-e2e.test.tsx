import { describe, expect, it, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import App from '../../App';

describe('App rendering and output mode selector', () => {
  afterEach(cleanup);

  it('renders the Quantity Theory page with the global mode selector', () => {
    render(<App />);
    expect(screen.getByRole('radiogroup', { name: /Output mode/ })).toBeDefined();
    expect(screen.getByRole('radio', { name: /^Absolute Numbers$/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Quantity Theory of Money', level: 1 })).toBeDefined();
  });

  it('does not render the retired data-import, econometric-model, or inflation-risk navigation', () => {
    render(<App />);
    expect(screen.queryByText(/^Data Import$/)).toBeNull();
    expect(screen.queryByText(/^Econometric Models$/)).toBeNull();
    expect(screen.queryByText(/^Inflation Risk$/)).toBeNull();
  });
});
