import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import './checks.css';

const states = {
  fail: { icon: XCircle, text: 'Failed', order: 0 },
  warn: { icon: AlertTriangle, text: 'Review', order: 1 },
  pass: { icon: CheckCircle2, text: 'Passed', order: 2 }
};

export function Readiness() {
  const [report, setReport] = useState(null);
  const [request, setRequest] = useState(0);
  const [pending, setPending] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    async function check() {
      try {
        const rows = await window.tower.readiness();
        if (!Array.isArray(rows) || !rows.length || !rows.every(row =>
          row && Object.hasOwn(states, row.level) && typeof row.label === 'string' &&
          typeof row.detail === 'string')) throw new Error();
        const ordered = [...rows].sort((a, b) => states[a.level].order - states[b.level].order);
        if (active) setReport({ rows: ordered, at: new Date() });
      } catch {
        if (active) setError(true);
      } finally {
        if (active) setPending(false);
      }
    }
    check();
    return () => { active = false; };
  }, [request]);

  function refresh() {
    setError(false);
    setPending(true);
    setRequest(n => n + 1);
  }

  const rows = report?.rows || [];
  const passed = rows.filter(row => row.level === 'pass').length;
  return <section className="card lwc-checks" aria-label="Readiness checks">
    <div className="strip">
      <div aria-live="polite">
        <h2>{pending ? 'Checking this host…' : error ? 'Checks unavailable' :
          passed + ' of ' + rows.length + ' checks passed'}</h2>
        <small>These checks leave servers and settings unchanged.</small>
      </div>
      <button type="button" onClick={refresh} disabled={pending}>
        <RefreshCw aria-hidden="true"/>{pending ? 'Checking…' : 'Refresh'}
      </button>
    </div>
    {error && <p className="lwc-checks-error" role="alert">
      Could not refresh the checks. {report && 'Showing previous results. '}Try again in a moment.
    </p>}
    {report && <div aria-busy={pending}>
      <div className="lwc-checks-summary">
        {Object.entries(states).map(([level, { text }]) =>
          <span key={level} data-level={level}>{text} <strong>{rows.filter(row => row.level === level).length}</strong></span>
        )}
        <time dateTime={report.at.toISOString()}>Last checked {report.at.toLocaleTimeString()}</time>
      </div>
      <ul>
        {rows.map(({ level, label, detail }) => {
          const { icon: Icon, text } = states[level];
          return <li key={label}>
            <span data-level={level}><Icon aria-hidden="true"/>{text}</span>
            <div><strong>{label}</strong><p>{detail}</p></div>
          </li>;
        })}
      </ul>
    </div>}
  </section>;
}
