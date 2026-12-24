// The two pages scripts/update-bks.mjs reads, on markup written here in the shape of theirs. The pages as they were
// saved are read by realfiles.test.ts.
import { describe, expect, it } from 'vitest';
import { parseHistoryPage, parseInstanceTable } from './cvrplib-html.ts';

const heading = (name: string, id: number): string => `
  <tr class="table-row-group ">
    <td class="text-nowrap" colspan="6">
      <button type="button" data-bs-target="#set-${id}"><i class="bi"></i></button>
      Set <strong>${name}</strong>
      <span class="text-muted small">(<a href="https://example.org/paper">Someone, 1999</a>)</span>
    </td>
    <td><a class="btn" href="/cvrplib/en/download/instance-set/${id}" title="Set File"><i></i></a>
        <a class="btn" href="/cvrplib/en/download/instance-set-bks/${id}" title="Set Solutions File"><i></i></a></td>
  </tr>`;

interface Cells {
  customers?: string;
  vehicles?: string;
  capacity?: string;
  best?: string;
  optimal?: string;
}

const instance = (name: string, id: number, cells: Cells = {}): string => {
  const { customers = '$100$', vehicles = '$25$', capacity = '$200$', best = '$827.3$', optimal = 'yes' } = cells;
  return `
  <tr class="collapse border-bottom" id="set-1">
    <td class="font-monospace">
      <a href="/cvrplib/en/download/instance/${id}" title="Instance File">
        ${name}
      </a>
    </td>
    <td class="text-end">${customers}</td>
    <td class="text-end">${vehicles}</td>
    <td class="text-end">${capacity}</td>
    <td class="text-end">
      <a href="/cvrplib/en/download/bks/${id}" title="Solution File">
        <!-- a comment with $1$ in it -->
        <span class="pe-none">${best}</span>
      </a>
    </td>
    <td class="text-center"><span class="badge">${optimal}</span></td>
    <td><a href="/cvrplib/en/plot/${id}"></a> <a href="/cvrplib/en/bounds/${id}"></a></td>
  </tr>`;
};

const table = (...rows: string[]): string => `<!doctype html><html><head><title>Instances</title></head><body>
  <table class="table"><thead><tr><th>Instance</th><th>|C|</th><th>K</th><th>Q</th><th>UB</th><th>Opt</th></tr></thead>
  <tbody>${rows.join('')}</tbody></table></body></html>`;

describe('the table of best-known values', () => {
  it('gives every set and every instance', () => {
    const page = parseInstanceTable(
      table(
        heading('Solomon', 22),
        instance('C101', 380),
        instance('RC208', 435, { vehicles: '$25$', capacity: '$1{,}000$', best: '$776.1$', optimal: 'no' }),
        heading('XTW', 24),
        instance('XTW-n1001', 835, {
          customers: '$1{,}000$',
          vehicles: '$—$',
          capacity: '$1{,}816$',
          best: '$35 / 134{,}094$',
          optimal: 'no',
        })
      )
    );
    expect(page.sets).toEqual([
      { name: 'Solomon', id: 22 },
      { name: 'XTW', id: 24 },
    ]);
    expect(page.rows).toEqual([
      {
        set: 'Solomon',
        id: 380,
        name: 'C101',
        customers: 100,
        vehicles: 25,
        capacity: 200,
        routes: null,
        cost: '827.3',
        optimal: true,
      },
      {
        set: 'Solomon',
        id: 435,
        name: 'RC208',
        customers: 100,
        vehicles: 25,
        capacity: 1000,
        routes: null,
        cost: '776.1',
        optimal: false,
      },
      {
        set: 'XTW',
        id: 835,
        name: 'XTW-n1001',
        customers: 1000,
        vehicles: null,
        capacity: 1816,
        routes: 35,
        cost: '134094',
        optimal: false,
      },
    ]);
  });

  it('is refused when it is laid out differently, rather than read wrongly', () => {
    const refused = (html: string, message: RegExp): void => expect(() => parseInstanceTable(html)).toThrow(message);
    refused('', /no instance row/);
    refused(table(), /no instance row/);
    refused('<html><body><h1>503 Service Unavailable</h1></body></html>', /no instance row/);
    refused(table(instance('C101', 380)), /C101 comes before any set/);
    refused(table('<tr><td>Set <strong>Solomon</strong></td></tr>', instance('C101', 380)), /no archive link/);
    refused(table(heading('Solomon', 22), instance('C101', 380, { best: '$?$' })), /UB of C101 is "\?"/);
    refused(table(heading('Solomon', 22), instance('C101', 380, { best: '' })), /UB of C101 is ""/);
    refused(table(heading('Solomon', 22), instance('C101', 380, { customers: '$n$' })), /\|C\| of C101/);
    refused(table(heading('Solomon', 22), instance('C101', 380, { capacity: '$2.5$' })), /Q of C101/);
    refused(table(heading('Solomon', 22), instance('C101', 380, { optimal: 'maybe' })), /Opt of C101 is "maybe"/);
    refused(
      table(heading('Solomon', 22), '<tr><td><a href="/cvrplib/en/download/instance/380">C101</a></td></tr>'),
      /row of C101 has 1 cells/
    );
  });
});

const entry = (value: string, status: string, reporter: string, time: string): string => `
  <tr>
    <td class="text-end">${value}</td>
    <td class="text-center">${status}</td>
    <td class="small"><div class="bound-comment"><div>${reporter}</div></div></td>
    <td class="font-monospace">${time}</td>
    <td><a href="/cvrplib/en/download/bound/1"><i></i></a></td>
  </tr>`;

const history = (name: string, ...rows: string[]): string => `<html><head>
  <title>Bound History: Instance ${name} – CVRPLib</title></head><body>
  <li>Bound History: <span class="font-monospace">${name}</span></li>
  <table><thead><tr><th>Value</th><th>Status</th><th>Reported By</th><th>Timestamp</th></tr></thead>
  <tbody>${rows.join('')}</tbody></table></body></html>`;

describe('an instance’s history page', () => {
  it('gives the values with their times, the newest first', () => {
    const page = parseHistoryPage(
      history(
        'XTW-n1001',
        entry('$35 / 134{,}094$', '<span class="badge">BKS</span>', 'A. Person', '2026/12/22 14:36:08'),
        entry('$36 / 140{,}001$', '', 'B. Person', '2026/11/02 17:40:48')
      )
    );
    expect(page).toEqual({
      name: 'XTW-n1001',
      rows: [
        { routes: 35, cost: '134094', time: '2026-12-22T14:36:08Z', current: true },
        { routes: 36, cost: '140001', time: '2026-11-02T17:40:48Z', current: false },
      ],
    });
  });

  it('never yields who reported a value, whatever that column holds', () => {
    const page = parseHistoryPage(
      history('XTW-n101', entry('$9 / 14{,}427$', '', 'BKS by A. Person 9 / 1', '2026/11/02 17:40:48'))
    );
    expect(JSON.stringify(page)).not.toContain('Person');
    expect(page.rows[0].current).toBe(false);
  });

  it('is refused when it is laid out differently', () => {
    const refused = (html: string, message: RegExp): void => expect(() => parseHistoryPage(html)).toThrow(message);
    refused('', /no "Bound History" title/);
    refused('<title>Bound History: Instance X</title>', /of X: no table body/);
    refused(history('X'), /of X: no row/);
    refused(history('X', '<tr><td>$1$</td></tr>'), /of X: a row has 1 cells/);
    refused(history('X', entry('$1$', '', '', 'yesterday')), /of X: time is "yesterday"/);
    refused(history('X', entry('$one$', '', '', '2026/11/02 17:40:48')), /a value of X is "one"/);
  });
});
