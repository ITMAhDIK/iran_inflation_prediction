import { useState } from 'react';
import { normalizeObservations, buildMetadata, validateObservations } from '../../engine/econometrics/data/validation';
import { buildAlignedSeries } from '../../engine/econometrics/data/schema';
import { buildDataset } from '../../engine/econometrics/data/schema';
import type { AlignedSeries, Dataset, Frequency, DateKind } from '../../types/econometrics/data';

interface Props {
  onImport: (dataset: ReturnType<typeof buildDataset>) => void;
}

export function DataImport({ onImport }: Props) {
  const [csv, setCsv] = useState('');
  const [preview, setPreview] = useState<string[][] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [frequency, setFrequency] = useState<Frequency>('monthly');
  const [kind, setKind] = useState<DateKind>('gregorian');

  const parseCsv = (input: string): string[][] => {
    // RFC-4180-style parser: quoted commas, escaped quotes and embedded newlines.
    const source = input.replace(/^\uFEFF/, '');
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (quoted) {
        if (ch === '"') {
          if (source[i + 1] === '"') { field += '"'; i++; }
          else quoted = false;
        } else field += ch;
      } else if (ch === '"' && field.length === 0) {
        quoted = true;
      } else if (ch === ',') {
        row.push(field.trim()); field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && source[i + 1] === '\n') i++;
        row.push(field.trim()); field = '';
        if (row.some(cell => cell.length > 0)) rows.push(row);
        row = [];
      } else {
        field += ch;
      }
    }
    if (quoted) throw new Error('Unclosed quoted field in CSV.');
    row.push(field.trim());
    if (row.some(cell => cell.length > 0)) rows.push(row);
    const width = rows[0]?.length ?? 0;
    const malformed = rows.findIndex((r, i) => i > 0 && r.length !== width);
    if (malformed >= 0) throw new Error(`Row ${malformed + 1} has ${rows[malformed].length} columns; expected ${width}.`);
    return rows;
  };

  const handleParse = () => {
    setErrors([]);
    try {
      const rows = parseCsv(csv);
      if (rows.length < 2) { setErrors(['CSV needs a header row and at least one data row.']); setPreview(null); return; }
      setPreview(rows.slice(0, 11));
    } catch (e) {
      setErrors([`Parse error: ${e instanceof Error ? e.message : String(e)}`]);
      setPreview(null);
    }
  };

  const handleImport = () => {
    setErrors([]);
    try {
      const rows = parseCsv(csv);
      if (rows.length < 2) throw new Error('CSV needs a header row and at least one data row.');
      const header = rows[0].map((h, i) => h || (i === 0 ? 'date' : `V${i}`));
      if (header.length < 2) throw new Error('CSV must contain a date column and at least one variable column.');
      if (new Set(header).size !== header.length) throw new Error('CSV column names must be unique.');
      const dateCol = 0;
      // Every other column is a numeric variable.
      const series = new Map<string, AlignedSeries>();
      for (let c = 1; c < header.length; c++) {
        const variableId = header[c] || `V${c}`;
        const raw: { date: string; value: number | null | string }[] = [];
        for (let r = 1; r < rows.length; r++) {
          raw.push({ date: rows[r][dateCol] ?? '', value: rows[r][c] ?? '' });
        }
        const obs = normalizeObservations(raw, kind);
        const valProb = validateObservations(obs, frequency, kind);
        if (!valProb.valid) {
          setErrors(valProb.problems.map(p => `[${variableId}] ${p.message}`).slice(0, 10));
          return;
        }
        if (!obs.some(o => o.value !== null)) throw new Error(`Column "${variableId}" contains no numeric observations.`);
        const meta = buildMetadata(variableId, variableId, frequency, kind, obs, 'User CSV import');
        series.set(variableId, buildAlignedSeries(variableId, obs, meta));
      }
      if (series.size === 0) throw new Error('No numeric variable columns found.');
      const dataset = buildDataset('imported-1', 'Imported dataset', series);
      onImport(dataset);
    } catch (e) {
      setErrors([`Import error: ${e instanceof Error ? e.message : String(e)}`]);
    }
  };

  return (
    <section className="econ-card">
      <h2>Data Management — CSV Import</h2>
      <p>Import a CSV with a date column first, followed by numeric variable columns. Quoted commas, escaped quotes and quoted multiline fields are supported. Gregorian (YYYY-MM-DD) or Jalali (jYYYY/MM/DD) dates are supported.</p>
      <label className="file-input">Load CSV file
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={async e => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              const contents = await file.text();
              setCsv(contents);
              setPreview(null);
              setErrors([]);
            } catch (error) {
              setErrors([`Could not read CSV file: ${error instanceof Error ? error.message : String(error)}`]);
            }
          }}
        />
      </label>
      <textarea
        className="csv-area"
        value={csv}
        onChange={e => setCsv(e.target.value)}
        placeholder="date,cpi,m2,exchange_rate\n2020-01-01,100,2500,135000\n2020-02-01,102,2580,137000"
        rows={8}
      />
      <div className="row">
        <label>Frequency <select value={frequency} onChange={e => setFrequency(e.target.value as Frequency)}><option>monthly</option><option>quarterly</option><option>annual</option></select></label>
        <label>Calendar <select value={kind} onChange={e => setKind(e.target.value as DateKind)}><option>gregorian</option><option>jalali</option></select></label>
        <button className="btn" onClick={handleParse}>Preview</button>
        <button className="btn btn-primary" onClick={handleImport}>Import dataset</button>
      </div>
      {errors.length > 0 && (
        <div className="errors">{errors.map(e => <div key={e}>• {e}</div>)}</div>
      )}
      {preview && (
        <div className="preview">
          <table>
            <thead>
              <tr>{preview[0].map(h => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {preview.slice(1).map((r, ri) => (
                <tr key={ri}>{r.map((c, ci) => <td key={ci}>{c}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
