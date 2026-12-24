// One route in detail: what it carries and how long it is, and stop by stop when the vehicle arrives, against the time
// window it was asked for.
import type { Instance, RouteReport, Rules } from '@/lab';
import type { Lang } from '@/i18n';
import { formatNumber } from '@/i18n';
import { amount } from './say';
import { words } from './words';

export default function StopTable({
  lang,
  instance,
  rules,
  detail,
}: {
  lang: Lang;
  instance: Instance;
  rules: Rules;
  detail: RouteReport;
}) {
  const t = words[lang];
  const count = (value: number): string => formatNumber(lang, value);
  const time = (units: number): string => amount(rules, units, lang);
  const from = rules.time(instance.ready[0] as number);
  const day = Math.max(1, rules.time(instance.due[0] as number) - from);
  const share = (units: number): string => `${Math.min(100, Math.max(0, ((units - from) / day) * 100))}%`;
  const stops = t.stops(detail.stops.length, count(detail.stops.length));
  return (
    <div className="lab-route-facts">
      <p>
        {[
          stops,
          t.routeLoad(count(detail.load), count(instance.capacity)),
          t.routeLength(time(detail.distance)),
          t.routeBack(time(detail.end), time(rules.time(instance.due[0] as number))),
        ].join(' · ')}
      </p>
      <details className="lab-stops">
        <summary>{t.stopTable}</summary>
        <div className="lab-scroll" tabIndex={0} role="region" aria-label={t.stopTable}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t.colStop}</th>
                <th scope="col">{t.colCustomer}</th>
                <th scope="col">{t.colArrives}</th>
                <th scope="col">{t.colWindow}</th>
                <th scope="col" aria-hidden="true" />
                <th scope="col">{t.colWaits}</th>
                <th scope="col">{t.colLate}</th>
              </tr>
            </thead>
            <tbody>
              {detail.stops.map((stop, index) => {
                const ready = rules.time(instance.ready[stop.customer] as number);
                const due = rules.time(instance.due[stop.customer] as number);
                return (
                  <tr key={index} data-late={stop.late > 0 || undefined}>
                    <td>{index + 1}</td>
                    <td>{stop.customer}</td>
                    <td>{time(stop.arrival)}</td>
                    <td className="nowrap">
                      {time(ready)} – {time(due)}
                    </td>
                    <td aria-hidden="true">
                      <span className="lab-window">
                        <span
                          className="lab-window-open"
                          style={{ left: share(ready), right: `calc(100% - ${share(due)})` }}
                        />
                        <span className="lab-window-now" style={{ left: share(stop.start) }} />
                      </span>
                    </td>
                    <td>{stop.wait > 0 ? time(stop.wait) : ''}</td>
                    <td>{stop.late > 0 ? time(stop.late) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
