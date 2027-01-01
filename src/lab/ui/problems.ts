// What went wrong, in the visitor's language: a plain sentence for every code of the data layer (../errors.ts lists
// them with their data), for every rule an answer can break, and for an engine that cannot run.
//
// A sentence names what is wrong and, where it is not obvious, what to do. The codes are complete by type; the texts
// are checked by problems.test.ts.
import { catalogSet, isLabError } from '@/lab';
import type {
  InstanceField,
  InstanceWarning,
  InstanceWarningCode,
  LabErrorCode,
  LabErrorData,
  Rules,
  SetId,
  Violation,
  ViolationCode,
} from '@/lab';
import type { Lang, Text } from '@/i18n';
import { formatNumber } from '@/i18n';
import { EngineError } from '@/lib/engine/types';

/** The data of a code as a sentence uses them. */
interface Said {
  /** As text; a number gets its thousands separators. */
  (key: string): string;
  lang: Lang;
  raw: LabErrorData;
}

function sayFrom(data: LabErrorData, lang: Lang): Said {
  const said = (key: string): string => {
    const value = data[key];
    if (typeof value === 'number') return Number.isInteger(value) ? formatNumber(lang, value) : String(value);
    return value ?? '';
  };
  return Object.assign(said, { lang, raw: data });
}

const FIELDS: Record<InstanceField, Text> = {
  node: { en: 'node number', ko: '노드 번호' },
  x: { en: 'x coordinate', ko: 'x 좌표' },
  y: { en: 'y coordinate', ko: 'y 좌표' },
  demand: { en: 'demand', ko: '수요량' },
  service: { en: 'service time', ko: '서비스 시간' },
  ready: { en: 'opening time', ko: '여는 시각' },
  due: { en: 'closing time', ko: '닫는 시각' },
  depot: { en: 'depot number', ko: '차고지 번호' },
  capacity: { en: 'capacity', ko: '적재 용량' },
  vehicles: { en: 'fleet size', ko: '차량 수' },
};

const fieldOf = (say: Said): string => FIELDS[say.raw.field as InstanceField]?.[say.lang] ?? say('field');

type Sentence = (say: Said) => Text;

const ERRORS: Record<LabErrorCode, Sentence> = {
  empty: () => ({
    en: 'The file is empty, or it could not be read. Files above 8 MB are not read.',
    ko: '파일이 비어 있거나 읽을 수 없습니다. 8MB보다 큰 파일은 읽지 않습니다.',
  }),
  'unknown-format': () => ({
    en: 'This is not an instance the Lab can read. It reads the VRPLIB layout (NAME : …, NODE_COORD_SECTION …) and the classic Solomon table.',
    ko: '실험실이 읽을 수 있는 인스턴스가 아닙니다. VRPLIB 형식(NAME : …, NODE_COORD_SECTION …)과 솔로몬의 고전 표 형식을 읽습니다.',
  }),
  'header-bad': (say) => ({
    en: `“${say('text')}” is not a header of the form KEY : value.`,
    ko: `“${say('text')}” 부분이 KEY : value 형식의 헤더가 아닙니다.`,
  }),
  'header-missing': (say) => ({
    en: `The header ${say('key')} is missing.`,
    ko: `${say('key')} 헤더가 없습니다.`,
  }),
  'header-duplicate': (say) => ({
    en: `The header ${say('key')} is given twice.`,
    ko: `${say('key')} 헤더가 두 번 나옵니다.`,
  }),
  'header-value': (say) => ({
    en: `The header ${say('key')} has a value the Lab cannot use: “${say('value')}”.`,
    ko: `${say('key')} 헤더에 쓸 수 없는 값이 있습니다: “${say('value')}”.`,
  }),
  'type-unsupported': (say) => ({
    en: `The file says TYPE ${say('value')}. The Lab reads vehicle routing with time windows only (VRPTW or CVRPTW).`,
    ko: `파일의 TYPE이 ${say('value')}입니다. 실험실은 시간 제약이 있는 차량 경로 문제(VRPTW 또는 CVRPTW)만 읽습니다.`,
  }),
  'edge-weight-unsupported': (say) => ({
    en: `The file says EDGE_WEIGHT_TYPE ${say('value')}. The Lab computes distances from coordinates only (EUC_2D).`,
    ko: `파일의 EDGE_WEIGHT_TYPE이 ${say('value')}입니다. 실험실은 좌표로 거리를 계산하는 파일(EUC_2D)만 읽습니다.`,
  }),
  'section-unsupported': (say) => ({
    en: `The Lab does not know the section ${say('section')}. It would change the problem, so the file is not read.`,
    ko: `실험실이 모르는 ${say('section')} 섹션이 있습니다. 문제가 달라질 수 있어 이 파일은 읽지 않습니다.`,
  }),
  'section-missing': (say) => ({
    en: `The section ${say('section')} is missing.`,
    ko: `${say('section')} 섹션이 없습니다.`,
  }),
  'section-duplicate': (say) => ({
    en: `The section ${say('section')} is given twice.`,
    ko: `${say('section')} 섹션이 두 번 나옵니다.`,
  }),
  'service-conflict': () => ({
    en: 'The file gives the service times twice: in a SERVICE_TIME header and in a SERVICE_TIME_SECTION.',
    ko: '서비스 시간이 SERVICE_TIME 헤더와 SERVICE_TIME_SECTION 두 곳에 있습니다.',
  }),
  'row-fields': (say) => ({
    en: `A row of ${say('section')} holds ${say('expected')} numbers; this one holds ${say('found')}.`,
    ko: `${say('section')}의 한 줄에는 숫자가 ${say('expected')}개 있어야 하는데 ${say('found')}개가 있습니다.`,
  }),
  'number-bad': (say) => ({
    en: `“${say('token')}” is not a number (${fieldOf(say)}).`,
    ko: `“${say('token')}” 부분이 숫자가 아닙니다(${fieldOf(say)}).`,
  }),
  'number-fraction': (say) => ({
    en: `“${say('token')}” is not a whole number (${fieldOf(say)}). These benchmarks are defined on whole numbers.`,
    ko: `“${say('token')}” 부분이 정수가 아닙니다(${fieldOf(say)}). 이 벤치마크들은 정수 데이터로 정의되어 있습니다.`,
  }),
  'number-range': (say) => ({
    en: `${say('token')} is out of range (${fieldOf(say)}: ${say('min')} to ${say('max')}).`,
    ko: `${say('token')} 값이 범위를 벗어났습니다(${fieldOf(say)}: ${say('min')}~${say('max')}).`,
  }),
  'node-id': (say) => ({
    en: `There is no node ${say('id')}: the nodes of this file are ${say('min')} to ${say('max')}.`,
    ko: `${say('id')}번 노드는 없습니다. 이 파일의 노드는 ${say('min')}번부터 ${say('max')}번까지입니다.`,
  }),
  'node-duplicate': (say) => ({
    en: `Node ${say('id')} is listed twice in ${say('section')}.`,
    ko: `${say('section')}에 ${say('id')}번 노드가 두 번 나옵니다.`,
  }),
  'node-count': (say) => ({
    en: `${say('section')} lists ${say('found')} of the ${say('expected')} nodes.`,
    ko: `${say('section')}에 노드 ${say('expected')}개 가운데 ${say('found')}개만 있습니다.`,
  }),
  'depot-count': (say) => ({
    en: `The file has ${say('count')} depots. The Lab reads instances with exactly one.`,
    ko: `차고지가 ${say('count')}개인 파일입니다. 실험실은 차고지가 하나인 인스턴스만 읽습니다.`,
  }),
  'depot-position': (say) => ({
    en: `The depot is node ${say('depot')}. It has to be the first node, because solution files number the customers after it.`,
    ko: `차고지가 ${say('depot')}번 노드입니다. 답 파일은 차고지 다음부터 고객 번호를 매기므로 차고지는 첫 번째 노드여야 합니다.`,
  }),
  'depot-demand': (say) => ({
    en: `The depot has a demand of ${say('value')}. It has to be 0.`,
    ko: `차고지의 수요량이 ${say('value')}입니다. 0이어야 합니다.`,
  }),
  'depot-service': (say) => ({
    en: `The depot has a service time of ${say('value')}. It has to be 0.`,
    ko: `차고지의 서비스 시간이 ${say('value')}입니다. 0이어야 합니다.`,
  }),
  'window-inverted': (say) => ({
    en: `The time window of node ${say('node')} opens at ${say('ready')}, after it closes at ${say('due')}.`,
    ko: `${say('node')}번 노드의 시간 창이 닫히는 시각(${say('due')})보다 늦게(${say('ready')}) 열립니다.`,
  }),
  'too-large': (say) => ({
    en: `The file has ${say('nodes')} nodes. The Lab reads up to ${say('max')}.`,
    ko: `노드가 ${say('nodes')}개인 파일입니다. 실험실은 ${say('max')}개까지 읽습니다.`,
  }),
  'line-unexpected': (say) => ({
    en: `The Lab cannot make sense of “${say('text')}”.`,
    ko: `“${say('text')}” 부분을 해석할 수 없습니다.`,
  }),
  'solution-empty': () => ({
    en: 'There is no route in this text. A solution has a line for every route, such as “Route #1: 5 12 9”.',
    ko: '경로가 하나도 없습니다. 답에는 “Route #1: 5 12 9”처럼 경로마다 한 줄이 있어야 합니다.',
  }),
  'route-duplicate': (say) => ({
    en: `Route #${say('number')} appears twice.`,
    ko: `Route #${say('number')} 줄이 두 번 나옵니다.`,
  }),
  'customer-bad': (say) => ({
    en: `“${say('token')}” is not a customer number.`,
    ko: `“${say('token')}” 부분이 고객 번호가 아닙니다.`,
  }),
  'cost-duplicate': () => ({ en: 'There are two Cost lines.', ko: 'Cost 줄이 두 번 나옵니다.' }),
  'cost-bad': (say) => ({
    en: `The Cost line holds “${say('token')}”, which is not a plain number.`,
    ko: `Cost 줄의 “${say('token')}” 부분이 숫자가 아닙니다.`,
  }),
  'matrix-size': (say) => ({
    en: `With ${say('nodes')} nodes, the table of all distances is too large for this page (${say('max')} is the limit). You can check solution files here, but nothing can run.`,
    ko: `노드가 ${say('nodes')}개라 모든 거리를 담은 표가 이 페이지에는 너무 큽니다(한도 ${say('max')}개). 답 파일은 검사할 수 있지만 실행은 할 수 없습니다.`,
  }),
  'engine-range': (say) => ({
    en: `The numbers of this instance are larger than the engine can count with (${say('value')}; the limit is ${say('max')}). Your own code can still run on it.`,
    ko: `이 인스턴스의 숫자는 엔진이 다룰 수 있는 범위보다 큽니다(${say('value')}, 한도 ${say('max')}). 직접 작성한 코드는 실행할 수 있습니다.`,
  }),
  'engine-fleet': (say) => ({
    en: `The answer to start from has ${say('routes')} routes, but there are only ${say('vehicles')} vehicles.`,
    ko: `출발점으로 고른 답은 경로가 ${say('routes')}개인데 차량은 ${say('vehicles')}대뿐입니다.`,
  }),
  'engine-visit': (say) => ({
    en: `The answer to start from cannot be used: it visits customer ${say('customer')} twice, or there is no such customer.`,
    ko: `출발점으로 고른 답을 쓸 수 없습니다. ${say('customer')}번 고객을 두 번 방문하거나, 그런 고객이 없습니다.`,
  }),
  'instance-unavailable': (say) =>
    say.raw.set === 'xtw'
      ? {
          en: `${say('name')} is not part of this site. Download its file from CVRPLIB and drop it here.`,
          ko: `${say('name')} 파일은 이 사이트에 없습니다. CVRPLIB에서 파일을 내려받아 여기에 놓으세요.`,
        }
      : {
          en: `${say('name')} could not be loaded. Check your connection and try again, or download the file from CVRPLIB and drop it here.`,
          ko: `${say('name')} 파일을 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도하거나, CVRPLIB에서 파일을 내려받아 여기에 놓으세요.`,
        },
};

/** The sentence of a code, without the line it is about. */
export function describeCode(code: LabErrorCode, data: LabErrorData, lang: Lang): string {
  return ERRORS[code](sayFrom(data, lang))[lang];
}

const LINE: Record<Lang, (line: string) => string> = {
  en: (line) => `Line ${line}: `,
  ko: (line) => `${line}번째 줄: `,
};

const ENGINE: Record<'unavailable' | 'refused', Text> = {
  unavailable: {
    en: 'The engine could not start in this browser. It needs WebAssembly and a connection for its first download. Press Run to try again.',
    ko: '이 브라우저에서 엔진을 시작하지 못했습니다. WebAssembly가 필요하고, 처음 한 번은 인터넷 연결이 있어야 합니다. 실행을 눌러 다시 시도해 보세요.',
  },
  refused: {
    en: 'The engine did not accept this instance.',
    ko: '엔진이 이 인스턴스를 받아들이지 않았습니다.',
  },
};

/** A part of the page that comes when it is first needed has not arrived. Asking for it again loads it again. */
export class NotLoaded extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = 'NotLoaded';
  }
}

/** For the second place of `import(...).then(use, notLoaded)`: a browser only has words of its own for it. */
export function notLoaded(error: unknown): never {
  throw new NotLoaded(error);
}

const NOT_LOADED: Text = {
  en: 'A part of this page could not be loaded. Check your connection and try again.',
  ko: '이 페이지의 일부를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 시도해 보세요.',
};

const UNKNOWN: Text = {
  en: 'Something went wrong that this page did not expect.',
  ko: '이 페이지가 예상하지 못한 문제가 생겼습니다.',
};

/** Any error as a sentence for the visitor. What the page did not expect is quoted as it is, after a plain sentence. */
export function describeError(error: unknown, lang: Lang): string {
  if (isLabError(error)) {
    const line = error.line === null ? '' : LINE[lang](formatNumber(lang, error.line));
    return line + describeCode(error.code, error.data, lang);
  }
  if (error instanceof EngineError) {
    if (error.reason === 'refused') return `${ENGINE.refused[lang]} (${error.message})`;
    return ENGINE.unavailable[lang];
  }
  if (error instanceof NotLoaded) return NOT_LOADED[lang];
  const message = error instanceof Error ? error.message : String(error ?? '');
  return message === '' ? UNKNOWN[lang] : `${UNKNOWN[lang]} (${message})`;
}

// ---------------------------------------------------------------------------------------------------------
// What was accepted, but is worth telling

const WARNINGS: Record<InstanceWarningCode, Sentence> = {
  'header-ignored': (say) => ({
    en: `The header ${say('key')} is unknown to the Lab and was not used.`,
    ko: `실험실이 모르는 ${say('key')} 헤더는 쓰지 않았습니다.`,
  }),
  'service-time-absent': () => ({
    en: 'The file has no service times, so every service takes 0.',
    ko: '파일에 서비스 시간이 없어 모두 0으로 두었습니다.',
  }),
  'demand-above-capacity': (say) => {
    const more = Number(say.raw.count) - 1;
    const others = formatNumber(say.lang, Math.max(0, more));
    return {
      en: `Customer ${say('customer')} asks for ${say('demand')}, more than a vehicle holds (${say('capacity')}): no route can serve it.${
        more > 0 ? ` The same goes for ${others} more.` : ''
      }`,
      ko: `${say('customer')}번 고객의 수요량(${say('demand')})이 차량의 적재 용량(${say('capacity')})보다 커서 어떤 경로로도 배송할 수 없습니다.${
        more > 0 ? ` 이런 고객이 ${others}명 더 있습니다.` : ''
      }`,
    };
  },
  'catalog-name-mismatch': (say) => {
    const set = catalogSet(say.raw.set as SetId)?.title ?? say('set');
    return {
      en: `This file is named like ${say('name')} of the ${set} set, but its numbers are different. It is scored the way that set is, and there is no best-known value to compare with.`,
      ko: `파일 이름은 ${set} 세트의 ${say('name')}이지만 숫자가 다릅니다. 그 세트의 규칙으로 채점하며, 비교할 최선의 값은 없습니다.`,
    };
  },
};

export function describeWarning(warning: InstanceWarning, lang: Lang): string {
  return WARNINGS[warning.code](sayFrom(warning.data, lang))[lang];
}

// ---------------------------------------------------------------------------------------------------------
// Broken rules

export interface ViolationContext {
  lang: Lang;
  rules: Rules;
  /** The number of customers. */
  customers: number;
  /** The number each route carries in the file it came from; without it, routes are numbered from 1. */
  labels?: readonly number[];
}

export interface DescribedViolation {
  text: string;
  /** The route it happens on (an index), or null when it is about the whole answer. */
  route: number | null;
  customer: number | null;
}

/** The number a route is called by. */
export function routeLabel(route: number, labels?: readonly number[]): string {
  return String(labels?.[route] ?? route + 1);
}

/** One broken rule in plain words, with the route and the customer it is about. */
export function describeViolation(violation: Violation, context: ViolationContext): DescribedViolation {
  const { lang, rules, labels } = context;
  const count = (value: number): string => formatNumber(lang, value);
  const amount = (units: number): string => formatNumber(lang, rules.toDisplay(units), rules.decimals);
  const label = (route: number): string => routeLabel(route, labels);
  const of = (text: Text, route: number | null, customer: number | null = null): DescribedViolation => ({
    text: text[lang],
    route,
    customer,
  });
  switch (violation.code) {
    case 'customer-missing': {
      const { customer } = violation;
      return of(
        { en: `Customer ${customer} is on no route.`, ko: `${customer}번 고객을 방문하는 경로가 없습니다.` },
        null,
        customer
      );
    }
    case 'customer-repeated': {
      const { customer, times, routes } = violation;
      const where = [...new Set(routes)].map(label);
      const list = where.join(', ');
      return of(
        {
          en: `Customer ${customer} is visited ${count(times)} times (${where.length === 1 ? 'route' : 'routes'} ${list}). Once is allowed.`,
          ko: `${customer}번 고객을 ${count(times)}번 방문합니다(${list}번 경로). 한 번만 방문해야 합니다.`,
        },
        routes[0] ?? null,
        customer
      );
    }
    case 'customer-out-of-range': {
      const { route, value } = violation;
      const n = count(context.customers);
      return of(
        value === 0
          ? {
              en: `Route ${label(route)} lists 0. That is the depot, which a route does not list.`,
              ko: `${label(route)}번 경로에 0이 있습니다. 0은 차고지이며 경로에 적지 않습니다.`,
            }
          : {
              en: `Route ${label(route)} lists ${value}, but the customers are 1 to ${n}.`,
              ko: `${label(route)}번 경로에 없는 고객 번호가 있습니다: ${value}. 고객은 1번부터 ${n}번까지입니다.`,
            },
        route
      );
    }
    case 'capacity-exceeded': {
      const { route, load, capacity, excess } = violation;
      return of(
        {
          en: `Route ${label(route)} carries ${count(load)}, which is ${count(excess)} more than a vehicle holds (${count(capacity)}).`,
          ko: `${label(route)}번 경로의 적재량(${count(load)})이 차량의 용량(${count(capacity)})보다 ${count(excess)}만큼 많습니다.`,
        },
        route
      );
    }
    case 'late-start': {
      const { route, customer, start, due, late } = violation;
      return of(
        {
          en: `Route ${label(route)} is ${amount(late)} late at customer ${customer}: service would start at ${amount(start)}, and the window closes at ${amount(due)}.`,
          ko: `${label(route)}번 경로가 ${customer}번 고객에게 ${amount(late)}만큼 늦습니다. 시간 창은 ${amount(due)}에 닫히는데 서비스가 ${amount(start)}에 시작됩니다.`,
        },
        route,
        customer
      );
    }
    case 'late-return': {
      const { route, end, due, late } = violation;
      return of(
        {
          en: `Route ${label(route)} is back at the depot at ${amount(end)}, ${amount(late)} after it closes (${amount(due)}).`,
          ko: `${label(route)}번 경로가 차고지에 ${amount(end)}에 돌아옵니다. 닫히는 시각(${amount(due)})보다 ${amount(late)}만큼 늦습니다.`,
        },
        route
      );
    }
    case 'fleet-exceeded': {
      const { routes, limit } = violation;
      return of(
        {
          en: `The answer has ${count(routes)} routes, and there are ${count(limit)} vehicles.`,
          ko: `경로가 ${count(routes)}개인데 차량은 ${count(limit)}대입니다.`,
        },
        null
      );
    }
  }
}

/** Every rule that can be broken, as a heading over the sentences above: "Too late (3)". */
export const violationTitles: Record<ViolationCode, Text> = {
  'customer-missing': { en: 'Customers left out', ko: '빠진 고객' },
  'customer-repeated': { en: 'Customers visited more than once', ko: '두 번 이상 방문한 고객' },
  'customer-out-of-range': { en: 'Entries that are no customer', ko: '고객 번호가 아닌 항목' },
  'capacity-exceeded': { en: 'Overloaded routes', ko: '용량을 넘은 경로' },
  'late-start': { en: 'Late at a customer', ko: '고객에게 늦게 도착' },
  'late-return': { en: 'Late back at the depot', ko: '차고지에 늦게 복귀' },
  'fleet-exceeded': { en: 'Too many routes', ko: '너무 많은 경로' },
};
