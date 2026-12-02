import { describe, expect, it } from 'vitest';
import { parseCsv } from '../../engine/econometrics/data/csv';

describe('CSV parser', () => {
  it('parses quoted commas and escaped quotes', () => {
    expect(parseCsv('date,name,value\n2020-01-01,"A, B",1\n2020-02-01,"She said ""Hi""",2')).toEqual([
      ['date', 'name', 'value'],
      ['2020-01-01', 'A, B', '1'],
      ['2020-02-01', 'She said "Hi"', '2'],
    ]);
  });

  it('preserves embedded newlines inside quoted fields', () => {
    expect(parseCsv('date,note\n2020-01-01,"first line\nsecond line"')).toEqual([
      ['date', 'note'],
      ['2020-01-01', 'first line\nsecond line'],
    ]);
  });

  it('strips a UTF-8 BOM and accepts CRLF line endings', () => {
    expect(parseCsv('\uFEFFdate,value\r\n2020-01-01,10')).toEqual([
      ['date', 'value'],
      ['2020-01-01', '10'],
    ]);
  });

  it('rejects malformed quoting and inconsistent row widths', () => {
    expect(() => parseCsv('date,value\n2020-01-01,"10')).toThrow('Unclosed quoted field');
    expect(() => parseCsv('date,value\n2020-01-01,10"')).toThrow('Unexpected quote');
    expect(() => parseCsv('date,value\n2020-01-01,10,extra')).toThrow('expected 2');
  });
});
