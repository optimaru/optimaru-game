// Sentences and figures the Lab says about answers, in both languages. What a number may be called is decided here, not
// in the components (docs/lab-page.md, "What must never be claimed"):
//
//   - a best-known value is the snapshot's, never "the record"; an answer that beats it is "better than our snapshot";
//   - where fewer routes come first, a difference in routes is said as such and never as a percentage;
//   - an answer that breaks a rule is compared with nothing.
import { compareOutcomes, instanceLinks } from '@/lab';
import type { BestKnown, CatalogEntry, Outcome, Rules } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber, htmlLang } from '@/i18n';
import type { Answer } from './session';
import { isRunning } from './session';
import { words } from './words';

/** A distance or a time in the unit of the set: "14,427", "827.3". */
export function amount(rules: Rules, units: number, lang: Lang): string {
  return formatNumber(lang, rules.toDisplay(units), rules.decimals);
}

export function routesText(routes: number, lang: Lang): string {
  const count = formatNumber(lang, routes);
  return lang === 'en' ? `${count} ${routes === 1 ? 'route' : 'routes'}` : `경로 ${count}개`;
}

/** "13 routes, 24,120". */
export function outcomeText(rules: Rules, outcome: Outcome, lang: Lang): string {
  return `${routesText(outcome.routes, lang)}, ${amount(rules, outcome.distance, lang)}`;
}

/** A share as a percentage without a sign. Two decimals below ten: on these sets a hundredth is a result. */
export function percentText(share: number, lang: Lang): string {
  const percent = Math.abs(share) * 100;
  if (percent === 0) return `${formatNumber(lang, 0)}%`;
  if (percent < 0.005) return `<${formatNumber(lang, 0.01, 2)}%`;
  return `${formatNumber(lang, percent, percent < 9.995 ? 2 : 1)}%`;
}

/** The same with its sign, for a column of gaps: "+0.52%", "−0.02%", "0%". */
export function gapText(share: number, lang: Lang): string {
  return `${share > 0 ? '+' : share < 0 ? '\u2212' : ''}${percentText(share, lang)}`;
}

/** A difference with its sign: "+2", "−1". */
export function signed(value: number, text: string): string {
  return `${value > 0 ? '+' : value < 0 ? '\u2212' : ''}${text}`;
}

/** The date of a moment in the data, in UTC as the data are, on one line. */
export function dateText(iso: string, lang: Lang, style: 'long' | 'medium' = 'long'): string {
  return new Intl.DateTimeFormat(htmlLang[lang], { dateStyle: style, timeZone: 'UTC' })
    .format(new Date(iso))
    .replaceAll(' ', '\u00a0');
}

/** A time limit as its button says it: "10 s", "5 min". */
export function limitText(ms: number, lang: Lang): string {
  if (ms >= 120_000 && ms % 60_000 === 0) {
    const minutes = formatNumber(lang, ms / 60_000);
    return lang === 'en' ? `${minutes} min` : `${minutes}분`;
  }
  const seconds = formatNumber(lang, ms / 1000, ms % 1000 === 0 ? 0 : 1);
  return lang === 'en' ? `${seconds} s` : `${seconds}초`;
}

/** A moment of a run: "<0.01 s", "0.42 s", "12.3 s". */
export function momentText(ms: number, lang: Lang): string {
  const seconds = Math.max(0, ms) / 1000;
  const text =
    ms > 0 && seconds < 0.005
      ? `<${formatNumber(lang, 0.01, 2)}`
      : formatNumber(lang, seconds, seconds < 9.995 ? 2 : 1);
  return lang === 'en' ? `${text} s` : `${text}초`;
}

/** How an answer stands, in a few words that follow its numbers. */
export interface Standing {
  tone: 'good' | 'behind' | 'broken' | 'none';
  text: string;
}

/**
 * Against the best known value, or against the simple baseline where there is none (a practice instance, a file of
 * the visitor's own).
 */
export function standingOf(
  rules: Rules,
  answer: Pick<Answer, 'outcome' | 'valid' | 'source'>,
  against: { best: BestKnown | null; baseline: Outcome | null },
  lang: Lang
): Standing {
  const { outcome, valid } = answer;
  if (outcome === null) return { tone: 'none', text: '' };
  if (!valid) {
    return { tone: 'broken', text: lang === 'en' ? 'breaks a rule, so it has no rank' : '규칙을 어겨 순위가 없습니다' };
  }
  const { best, baseline } = against;
  if (best !== null) {
    const { verdict, routes, gap } = compareOutcomes(rules, outcome, best);
    if (verdict === 'better') {
      // Nothing is better than an optimal value: somebody made a mistake, and that is no reason for a green lamp.
      return best.optimal
        ? {
            tone: 'behind',
            text: lang === 'en' ? 'below a value that is marked as proven optimal' : '최적으로 증명된 값보다 좋은 답',
          }
        : {
            tone: 'good',
            text: lang === 'en' ? 'better than the best known in our snapshot' : '스냅샷의 최선보다 좋은 답',
          };
    }
    if (verdict === 'equal') {
      return best.optimal
        ? {
            tone: 'good',
            text:
              lang === 'en'
                ? 'equals the best known, which is marked as proven optimal'
                : '알려진 최선과 같음 (최적으로 증명된 값)',
          }
        : { tone: 'good', text: lang === 'en' ? 'equals the best known' : '알려진 최선과 같음' };
    }
    if (gap === null) {
      const count = formatNumber(lang, routes);
      return {
        tone: 'behind',
        text:
          lang === 'en'
            ? `${count} ${routes === 1 ? 'route' : 'routes'} more than the best known`
            : `알려진 최선보다 경로 ${count}개 많음`,
      };
    }
    return {
      tone: 'behind',
      text:
        lang === 'en'
          ? `${percentText(gap, lang)} behind the best known`
          : `알려진 최선보다 ${percentText(gap, lang)} 김`,
    };
  }
  if (answer.source.kind === 'baseline') {
    return { tone: 'none', text: lang === 'en' ? 'a simple baseline' : '간단한 기준 답' };
  }
  if (baseline !== null) {
    const { verdict, routes, gap } = compareOutcomes(rules, outcome, baseline);
    if (verdict === 'equal') {
      return { tone: 'none', text: lang === 'en' ? 'the same as the simple baseline' : '간단한 기준 답과 같음' };
    }
    if (gap === null) {
      const count = formatNumber(lang, Math.abs(routes));
      const word = Math.abs(routes) === 1 ? 'route' : 'routes';
      return routes < 0
        ? {
            tone: 'good',
            text:
              lang === 'en'
                ? `${count} ${word} fewer than a simple baseline`
                : `간단한 기준 답보다 경로 ${count}개 적음`,
          }
        : {
            tone: 'behind',
            text:
              lang === 'en'
                ? `${count} ${word} more than a simple baseline`
                : `간단한 기준 답보다 경로 ${count}개 많음`,
          };
    }
    const percent = percentText(gap, lang);
    return verdict === 'better'
      ? {
          tone: 'good',
          text: lang === 'en' ? `${percent} shorter than a simple baseline` : `간단한 기준 답보다 ${percent} 짧음`,
        }
      : {
          tone: 'behind',
          text: lang === 'en' ? `${percent} longer than a simple baseline` : `간단한 기준 답보다 ${percent} 김`,
        };
  }
  return { tone: 'none', text: '' };
}

/**
 * What a run made of the answer it started from: "0.42% shorter than #1", "no better than #1". Its first numbers are
 * those of that answer, and no result of its own: as long as it goes on with them it is just "from #1". Null for a run
 * that started from nothing, or from an answer that breaks a rule or has left the scoreboard.
 */
export function progressText(rules: Rules, answer: Answer, answers: readonly Answer[], lang: Lang): string | null {
  const start = answers.find((each) => each.number === answer.startedFrom);
  if (!start?.valid || start.outcome === null || !answer.valid || answer.outcome === null) return null;
  const name = start.number === 0 ? words[lang].fromBaseline : `#${start.number}`;
  const { verdict, routes, gap } = compareOutcomes(rules, answer.outcome, start.outcome);
  if (verdict === 'equal') {
    if (isRunning(answer)) return words[lang].fromAnswer(name);
    return lang === 'en' ? `no better than ${name}` : `${name}보다 나아지지 않음`;
  }
  if (gap !== null) {
    const percent = percentText(gap, lang);
    return lang === 'en'
      ? `${percent} ${gap < 0 ? 'shorter' : 'longer'} than ${name}`
      : `${name}보다 ${percent} ${gap < 0 ? '짧음' : '김'}`;
  }
  const count = formatNumber(lang, Math.abs(routes));
  return lang === 'en'
    ? `${count} ${Math.abs(routes) === 1 ? 'route' : 'routes'} ${routes < 0 ? 'fewer' : 'more'} than ${name}`
    : `${name}보다 경로 ${count}개 ${routes < 0 ? '적음' : '많음'}`;
}

/** Who made an answer, as the scoreboard and the menus call it. */
export function sourceText(answer: Pick<Answer, 'source'>, lang: Lang): { title: string; detail: string } {
  const { source } = answer;
  switch (source.kind) {
    case 'baseline':
      return lang === 'en'
        ? { title: 'Simple baseline', detail: 'nearest customer first' }
        : { title: '간단한 기준 답', detail: '가장 가까운 고객부터' };
    case 'engine':
      return {
        title: 'optimaru',
        detail:
          lang === 'en'
            ? `${limitText(source.limitMs, lang)}, seed ${source.seed}`
            : `${limitText(source.limitMs, lang)}, 시드 ${source.seed}`,
      };
    case 'code':
      return {
        title: lang === 'en' ? 'Your code' : '내 코드',
        detail: `${source.program}, ${limitText(source.limitMs, lang)}`,
      };
    case 'file':
      return {
        title: lang === 'en' ? 'Solution file' : '답 파일',
        detail: source.name || (lang === 'en' ? 'pasted text' : '붙여 넣은 텍스트'),
      };
  }
}

/** The two addresses of the public mirror a file is asked from, one after the other: "a.net or b.com". */
export function mirrorHosts(entry: CatalogEntry | undefined, lang: Lang): string {
  const mirror = entry ? instanceLinks(entry).mirror : null;
  if (!mirror) return '';
  return [mirror.cdn, mirror.raw].map((address) => new URL(address).host).join(lang === 'en' ? ' or ' : ' 또는 ');
}

/** One line for a menu: "#3 optimaru: 13 routes, 24,120". */
export function answerLine(rules: Rules, answer: Answer, lang: Lang): string {
  const { title } = sourceText(answer, lang);
  const who = answer.number === 0 ? title : `#${answer.number} ${title}`;
  return answer.outcome === null ? who : `${who}: ${outcomeText(rules, answer.outcome, lang)}`;
}
