import {
  FIXATION,
  PROJECTION,
  PROJECTION_TIP,
  type Profile,
} from '@/lib/catalog/model';

// Gráficos da ficha olfativa. Cada um tem o mesmo conteúdo em texto, no rótulo
// ou ao lado.
type Axis = Profile['axes'][number];

const point = (radius: number, angle: number, center = 150) =>
  [center + radius * Math.cos(angle), center + radius * Math.sin(angle)].map(
    (value) => value.toFixed(1),
  );

export const axisWord = (value: number) =>
  value >= 8
    ? 'Alta'
    : value >= 5
      ? 'Média'
      : value >= 2
        ? 'Leve'
        : 'Quase nada';

export function Signature({ axes, color }: { axes: Axis[]; color: string }) {
  if (axes.length < 3) return null;
  const angle = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
  const radius = (value: number) => 14 + value * 8.2;
  const shape = (scale: number) =>
    `M${axes
      .map((axis, i) => point(radius(axis.value) * scale, angle(i)).join(' '))
      .join('L')}Z`;
  return (
    <svg
      className="sig"
      viewBox="-70 -4 440 308"
      role="img"
      aria-label={`DNA olfativo: ${axes.map((axis) => `${axis.name} ${axis.value} de 10`).join(', ')}`}
    >
      {[0.33, 0.66, 1].map((step) => (
        <circle
          key={step}
          cx="150"
          cy="150"
          r={14 + 82 * step}
          fill="none"
          stroke="currentColor"
          strokeOpacity=".14"
        />
      ))}
      {[1, 0.76, 0.52].map((scale, i) => (
        <path
          key={scale}
          d={shape(scale)}
          fill={color}
          fillOpacity={0.12 + i * 0.07}
          stroke={color}
          strokeWidth={i ? 0.6 : 1.4}
          strokeLinejoin="round"
        />
      ))}
      {axes.map((axis, i) => {
        const [x, y] = point(radius(axis.value), angle(i));
        const [labelX, labelY] = point(118, angle(i));
        const side = Math.cos(angle(i));
        return (
          <g key={axis.code}>
            <circle cx={x} cy={y} r="3.2" fill={color} />
            <text
              x={labelX}
              y={Number(labelY) + 4}
              fontSize="12"
              fill="currentColor"
              textAnchor={
                Math.abs(side) < 0.2 ? 'middle' : side > 0 ? 'start' : 'end'
              }
            >
              {axis.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function Presence({ value }: { value: number }) {
  return (
    <div className="pres">
      <svg viewBox="0 0 400 220" aria-hidden="true">
        {[5, 4, 3, 2, 1].map((step) => {
          const r = step * 37;
          const on = step <= value;
          return (
            <path
              key={step}
              d={`M${200 - r} 206A${r} ${r} 0 0 1 ${200 + r} 206`}
              fill={on ? 'var(--ad)' : 'none'}
              fillOpacity={on ? 0.12 : 0}
              stroke="currentColor"
              strokeOpacity={on ? 0.6 : 0.2}
              strokeDasharray={on ? undefined : '3 5'}
            />
          );
        })}
        <circle cx="200" cy="180" r="7" fill="currentColor" />
        <path d="M186 206c0-11 6-17 14-17s14 6 14 17" fill="currentColor" />
      </svg>
      <p>
        <b>{PROJECTION[value]}.</b> {PROJECTION_TIP[value]}.
      </p>
    </div>
  );
}

export function Fixation({ value }: { value: number }) {
  return (
    <>
      <div className="fix" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((step) => (
          <i key={step} className={step <= value ? 'on' : undefined} />
        ))}
      </div>
      <p>
        <b>{FIXATION[value]}.</b> <span className="sr">{value} de 5. </span>
        Pele, clima e quantidade mudam o resultado.
      </p>
    </>
  );
}

const SEASONS = [
  ['primavera', -90],
  ['verao', 0],
  ['outono', 90],
  ['inverno', 180],
] as const;

export const contextWord = (score: number) =>
  score >= 90
    ? 'combina muito'
    : score >= 70
      ? 'combina'
      : score >= 45
        ? 'com moderação'
        : 'pouco indicado';

type Context = Profile['contexts'][number];

export function Seasons({ contexts }: { contexts: Context[] }) {
  const get = (code: string) => contexts.find((entry) => entry.code === code);
  const seasons = SEASONS.flatMap(([code, start]) => {
    const entry = get(code);
    return entry ? [{ entry, start }] : [];
  });
  const day = get('dia');
  const night = get('noite');
  if (!seasons.length) return null;
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const arc = (start: number) =>
    `M${point(112, rad(start + 3)).join(' ')}A112 112 0 0 1 ${point(112, rad(start + 87)).join(' ')}`;
  const daylight =
    day && night && day.score + night.score > 0
      ? (144 * day.score) / (day.score + night.score)
      : null;
  return (
    <svg
      className="seas"
      viewBox="-50 0 400 300"
      role="img"
      aria-label={[...seasons.map(({ entry }) => entry), day, night]
        .flatMap((entry) =>
          entry ? `${entry.name}: ${contextWord(entry.score)}` : [],
        )
        .join('; ')}
    >
      {seasons.map(({ entry, start }) => {
        const middle = rad(start + 45);
        const [x, y] = point(136, middle);
        return (
          <g key={entry.code}>
            <path
              d={arc(start)}
              fill="none"
              stroke="currentColor"
              strokeOpacity=".12"
              strokeWidth="26"
            />
            <path
              d={arc(start)}
              pathLength="100"
              strokeDasharray={`${entry.score} 100`}
              fill="none"
              stroke="var(--ad)"
              strokeWidth="26"
            />
            <text
              x={x}
              y={Number(y) + 4}
              fontSize="13"
              fill="currentColor"
              textAnchor={Math.cos(middle) > 0 ? 'start' : 'end'}
            >
              {entry.name}
            </text>
          </g>
        );
      })}
      {daylight !== null && (
        <>
          <clipPath id="dia-noite">
            <circle cx="150" cy="150" r="72" />
          </clipPath>
          <g clipPath="url(#dia-noite)">
            <rect x="78" y="78" width="144" height={daylight} fill="#e6cd92" />
            <rect
              x="78"
              y={78 + daylight}
              width="144"
              height="144"
              fill="#1a1612"
            />
          </g>
          {daylight > 24 && (
            <text
              x="150"
              y={78 + daylight / 2 + 5}
              textAnchor="middle"
              fontSize="14"
              fill="#2a2312"
            >
              Dia
            </text>
          )}
          {daylight < 120 && (
            <text
              x="150"
              y={150 + daylight / 2 + 5}
              textAnchor="middle"
              fontSize="14"
              fill="#f5f0e8"
            >
              Noite
            </text>
          )}
        </>
      )}
    </svg>
  );
}
