// What the Lab's data layer refuses, and how it says so.
//
// Every refusal is a LabError with a code and the data that explain it: the page shows it in the visitor's
// language by code, and `message` is an English fallback for logs and tests. A parser names the line (1-based)
// of the text it could not accept.

export type LabErrorCode =
  // Reading an instance file (instance.ts). In the classic text `section` is VEHICLE or CUSTOMER.
  | 'empty' // the text holds nothing
  | 'unknown-format' // neither VRPLIB nor the classic Solomon text layout
  | 'header-bad' // a line before the first section that is not "KEY : value" { text }
  | 'header-missing' // DIMENSION or CAPACITY is absent { key }
  | 'header-duplicate' // a header given twice { key }
  | 'header-value' // a header whose value is no number, or a DIMENSION below 2 { key, value }
  | 'type-unsupported' // TYPE is not VRPTW or CVRPTW { value }
  | 'edge-weight-unsupported' // EDGE_WEIGHT_TYPE is not EUC_2D { value }
  | 'section-unsupported' // a section the Lab does not read, which would change the problem { section }
  | 'section-missing' // a section that is needed { section }
  | 'section-duplicate' // a section given twice { section }
  | 'service-conflict' // both a SERVICE_TIME header and a SERVICE_TIME_SECTION
  | 'row-fields' // a row with the wrong number of fields { section, expected, found }
  | 'number-bad' // a field that is not a number { token, field: an InstanceField }
  | 'number-fraction' // a field with a fractional part { token, field }
  | 'number-range' // a field outside the accepted range { token, field, min, max }
  | 'node-id' // a node number outside the file's range { id, min, max }
  | 'node-duplicate' // a node listed twice in one section { id, section }
  | 'node-count' // a section that does not list every node once { section, expected, found }
  | 'depot-count' // not exactly one depot { count }
  | 'depot-position' // the depot is not the first node { depot }
  | 'depot-demand' // the depot has a demand { value }
  | 'depot-service' // the depot has a service time { value }
  | 'window-inverted' // a window that opens after it closes; node 0 is the depot { node, ready, due }
  | 'too-large' // more nodes than the Lab reads { nodes, max }
  | 'line-unexpected' // a line that belongs to nothing (text after EOF, words among the rows) { text }
  // Reading a solution file (solution.ts).
  | 'solution-empty' // no "Route #k:" line
  | 'route-duplicate' // two lines with the same route number { number }
  | 'customer-bad' // a route entry that is not a non-negative integer { token }
  | 'cost-duplicate' // two Cost lines
  | 'cost-bad' // a Cost line without a plain decimal number { token }
  // Building a matrix or an engine problem (rules.ts, engine.ts).
  | 'matrix-size' // too many nodes for a full distance matrix { nodes, max }
  | 'engine-range' // a number the engine's score cannot hold exactly { what: cost, fleet, demand or horizon; value, max }
  | 'engine-fleet' // more routes than the engine problem has vehicles { routes, vehicles }
  | 'engine-visit' // routes the engine cannot hold: a customer twice, or a number that is no customer { customer }
  // Loading a published instance (load.ts).
  | 'instance-unavailable'; // no address delivered the published file { name, set, reason }

export type LabErrorData = Readonly<Record<string, string | number>>;

export class LabError extends Error {
  readonly code: LabErrorCode;
  /** The 1-based line of the text that was refused, or null when the refusal is about the file as a whole. */
  readonly line: number | null;
  /** What the code's comment above lists in braces. */
  readonly data: LabErrorData;

  constructor(code: LabErrorCode, message: string, data: LabErrorData = {}, line: number | null = null) {
    super(line === null ? message : `line ${line}: ${message}`);
    this.name = 'LabError';
    this.code = code;
    this.line = line;
    this.data = data;
  }
}

export function isLabError(value: unknown): value is LabError {
  return value instanceof LabError;
}

/** A piece of a visitor's text as an error quotes it: a file without line breaks must not end up in a message. */
export function clip(text: string, length = 40): string {
  return text.length <= length ? text : `${text.slice(0, length)}...`;
}
