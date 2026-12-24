import { useId, type ReactNode } from 'react';
import { mix } from '@/lib/color';
import type { NoteKind } from '@/lib/catalog/notes';

// Ilustrações das notas olfativas, do protótipo V18: volume por gradiente e
// traço de gravura. Só desenho; o nome da nota sempre aparece em texto.
const pol = (r: number, a: number, cx = 50, cy = 50) => [
  (cx + r * Math.cos(a)).toFixed(1),
  (cy + r * Math.sin(a)).toFixed(1),
];
const rng = (n: number) => Array.from({ length: n }, (_, i) => i);
const petal = (len: number, w: number, a: number, cx = 50, cy = 50) => {
  const p = (r: number, o: number) => pol(r, a + o, cx, cy).join(' ');
  return `M${cx} ${cy}C${p(len * 0.45, -w)} ${p(len * 0.95, -w * 0.75)} ${p(len, 0)}C${p(len * 0.95, w * 0.75)} ${p(len * 0.45, w)} ${cx} ${cy}Z`;
};
export function Ingredient({
  kind,
  color,
  size = 100,
}: {
  kind: NoteKind;
  color: string;
  size?: number;
}) {
  const id = useId().replace(/:/g, ''),
    g = `url(#g${id})`,
    hi = mix(color, '#fff8ea', 0.55),
    dk = mix(color, '#14100a', 0.55),
    ln = mix(color, '#14100a', 0.7);
  const S = {
    stroke: ln,
    strokeWidth: 0.7,
    strokeOpacity: 0.55,
    fill: 'none',
    strokeLinecap: 'round',
  } as const;
  const sphere = (cx: number, cy: number, r: number, k = 0) => (
    <g key={k}>
      <circle cx={cx} cy={cy} r={r} fill={g} />
      <ellipse
        cx={cx - r * 0.32}
        cy={cy - r * 0.38}
        rx={r * 0.3}
        ry={r * 0.2}
        fill="#fff"
        opacity=".35"
      />
    </g>
  );
  const draw: Record<NoteKind, () => ReactNode> = {
    citrus: () => (
      <>
        <circle cx="50" cy="50" r="42" fill={g} />
        <circle cx="50" cy="50" r="37.5" fill={mix(color, '#fff8e6', 0.82)} />
        <circle cx="50" cy="50" r="35" fill={mix(color, '#fff', 0.1)} />
        {rng(9).map((i) => {
          const a = (i * 2 * Math.PI) / 9,
            b = a + (2 * Math.PI) / 9 - 0.1,
            [x1, y1] = pol(33.5, a + 0.05),
            [x2, y2] = pol(33.5, b);
          const [cx, cy] = pol(4, (a + b) / 2);
          return (
            <path
              key={i}
              d={`M${cx} ${cy}L${x1} ${y1}A33.5 33.5 0 0 1 ${x2} ${y2}Z`}
              fill={g}
              stroke={mix(color, '#fff8e6', 0.8)}
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          );
        })}
        {rng(27).map((i) => {
          const a = (i * 2 * Math.PI) / 27;
          const [x1, y1] = pol(14 + (i % 3) * 4, a),
            [x2, y2] = pol(22 + (i % 3) * 3, a + 0.03);
          return (
            <path
              key={'l' + i}
              d={`M${x1} ${y1}L${x2} ${y2}`}
              stroke="#fff"
              strokeOpacity=".45"
              strokeWidth="1"
              strokeLinecap="round"
            />
          );
        })}
      </>
    ),
    flower: () => (
      <>
        {rng(6).map((i) => (
          <path
            key={i}
            d={petal(44, 0.62, (i * Math.PI) / 3 + 0.2)}
            fill={g}
            stroke={ln}
            strokeOpacity=".35"
            strokeWidth=".6"
          />
        ))}
        {rng(6).map((i) => (
          <path
            key={'s' + i}
            d={petal(30, 0.44, (i * Math.PI) / 3 + 0.72)}
            fill={mix(color, '#ffffff', 0.28)}
            stroke={ln}
            strokeOpacity=".3"
            strokeWidth=".5"
          />
        ))}
        {rng(14).map((i) => {
          const [x, y] = pol(4 + (i % 3) * 3, i * 2.4);
          return <circle key={'c' + i} cx={x} cy={y} r="1.7" fill="#c9952c" />;
        })}
      </>
    ),
    rose: () => (
      <>
        {rng(5).map((i) => (
          <path
            key={i}
            d={petal(46, 0.85, i * 1.257)}
            fill={g}
            stroke={ln}
            strokeOpacity=".3"
            strokeWidth=".6"
          />
        ))}
        {rng(5).map((i) => (
          <path
            key={'a' + i}
            d={petal(35, 0.85, i * 1.257 + 0.6)}
            fill={mix(color, '#14100a', 0.12)}
            stroke={ln}
            strokeOpacity=".35"
            strokeWidth=".6"
          />
        ))}
        {rng(4).map((i) => (
          <path
            key={'b' + i}
            d={petal(24, 0.9, i * 1.57 + 0.3)}
            fill={mix(color, '#14100a', 0.28)}
            stroke={ln}
            strokeOpacity=".4"
            strokeWidth=".6"
          />
        ))}
        <path
          d="M50 42c7 0 10 6 6 11s-12 3-11-3 8-5 8 0-5 4-5 1"
          {...S}
          strokeWidth="1.2"
          strokeOpacity=".8"
        />
      </>
    ),
    pod: () => (
      <>
        {[
          [-14, 0],
          [2, 8],
          [16, -2],
        ].map(([dx, r], i) => (
          <g key={i} transform={`translate(${dx} 0) rotate(${r + 18} 50 50)`}>
            <path d="M50 4C56 20 55 78 49 96C44 80 45 22 50 4Z" fill={g} />
            <path d="M50 10C52 34 51 70 49 90" {...S} />
            <path
              d="M48 18C47 40 47 60 47.5 80"
              stroke={hi}
              strokeOpacity=".5"
              strokeWidth=".8"
              fill="none"
            />
          </g>
        ))}
      </>
    ),
    pepper: () => (
      <>
        {[
          [34, 36, 14],
          [62, 30, 12],
          [50, 58, 16],
          [74, 56, 11],
          [28, 66, 11],
          [62, 80, 10],
        ].map(([x, y, r], i) => (
          <g key={i}>
            {sphere(x, y, r)}
            <path
              d={`M${x - r * 0.6} ${y}q${r * 0.5} -${r * 0.5} ${r * 1.1} 0M${x - r * 0.4} ${y + r * 0.4}q${r * 0.5} -${r * 0.3} ${r * 0.9} .5`}
              {...S}
            />
          </g>
        ))}
      </>
    ),
    stick: () => (
      <>
        {[
          [-13, -8],
          [4, 5],
          [18, 0],
        ].map(([dx, r], i) => (
          <g key={i} transform={`translate(${dx} 0) rotate(${r + 24} 50 50)`}>
            <rect x="42" y="6" width="14" height="88" rx="5" fill={g} />
            <path d="M46 8V92M52 8V92" {...S} />
            <ellipse cx="49" cy="8" rx="7" ry="3.4" fill={dk} />
            <path
              d="M45 8c2-2 6-2 7 0s-3 2-3 .6"
              stroke={hi}
              strokeWidth=".9"
              fill="none"
            />
          </g>
        ))}
      </>
    ),
    wood: () => (
      <>
        <ellipse cx="50" cy="52" rx="44" ry="40" fill={dk} />
        <ellipse cx="50" cy="49" rx="42" ry="38" fill={g} />
        {rng(7).map((i) => (
          <ellipse
            key={i}
            cx={50 - i * 0.7}
            cy={49 + i * 0.5}
            rx={36 - i * 5.2}
            ry={32 - i * 4.6}
            {...S}
            strokeOpacity={0.5 - i * 0.03}
          />
        ))}
        <path d="M50 49L78 22" {...S} strokeWidth="1.1" />
      </>
    ),
    resin: () => (
      <>
        <path d="M24 34L46 10L76 20L90 52L70 86L34 90L10 60Z" fill={g} />
        <path d="M24 34L46 10L50 44Z" fill="#fff" opacity=".28" />
        <path d="M46 10L76 20L50 44Z" fill="#fff" opacity=".12" />
        <path d="M76 20L90 52L50 44Z" fill="#000" opacity=".06" />
        <path d="M90 52L70 86L50 44Z" fill="#000" opacity=".2" />
        <path d="M70 86L34 90L50 44Z" fill="#000" opacity=".28" />
        <path d="M34 90L10 60L50 44Z" fill="#000" opacity=".12" />
        <path d="M30 40l8 6-6 8z" fill="#fff" opacity=".45" />
      </>
    ),
    apple: () => (
      <>
        <path
          d="M50 26C62 14 90 20 88 50C86 78 66 94 56 92C52 91 48 91 44 92C34 94 14 78 12 50C10 20 38 14 50 26Z"
          fill={g}
        />
        <path
          d="M50 28C49 18 52 10 58 6"
          stroke="#5b4326"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
        />
        <path d="M58 14C66 4 80 6 84 10C78 20 66 20 58 14Z" fill="#7f9152" />
        <ellipse
          cx="30"
          cy="42"
          rx="7"
          ry="12"
          fill="#fff"
          opacity=".32"
          transform="rotate(18 30 42)"
        />
      </>
    ),
    fruit: () => (
      <>
        <circle cx="50" cy="52" r="41" fill={g} />
        <path d="M50 11C40 30 40 72 50 93" {...S} strokeWidth="1.2" />
        <path d="M50 12C56 2 72 4 76 8C70 18 58 18 50 12Z" fill="#7f9152" />
        <ellipse
          cx="32"
          cy="36"
          rx="9"
          ry="13"
          fill="#fff"
          opacity=".28"
          transform="rotate(28 32 36)"
        />
      </>
    ),
    berry: () => (
      <>
        {[
          [38, 38, 20],
          [64, 46, 19],
          [44, 68, 18],
        ].map(([x, y, r], i) => sphere(x, y, r, i))}
        <path d="M50 22C54 8 66 4 74 6C72 16 62 22 50 22Z" fill="#7f9152" />
      </>
    ),
    bean: () => (
      <>
        {[
          [34, 40, -24],
          [64, 44, 30],
          [46, 70, 8],
        ].map(([x, y, r], i) => (
          <g key={i} transform={`rotate(${r} ${x} ${y})`}>
            <ellipse cx={x} cy={y} rx="15" ry="22" fill={g} />
            <path
              d={`M${x} ${y - 20}C${x + 5} ${y - 6} ${x - 5} ${y + 6} ${x} ${y + 20}`}
              stroke={ln}
              strokeWidth="1.8"
              fill="none"
            />
            <ellipse
              cx={x - 6}
              cy={y - 7}
              rx="2.6"
              ry="7"
              fill="#fff"
              opacity=".22"
            />
          </g>
        ))}
      </>
    ),
    leaf: () => (
      <>
        {[
          [-16, -26],
          [14, 22],
          [0, 0],
        ].map(([dx, r], i) => (
          <g key={i} transform={`translate(${dx} 0) rotate(${r} 50 90)`}>
            <path
              d="M50 94C22 66 30 26 50 6C70 26 78 66 50 94Z"
              fill={g}
              stroke={ln}
              strokeOpacity=".3"
              strokeWidth=".6"
            />
            <path
              d="M50 92V14M50 78L35 64M50 78L65 64M50 60L34 46M50 60L66 46M50 42L38 31M50 42L62 31"
              {...S}
            />
          </g>
        ))}
      </>
    ),
    sprig: () => (
      <>
        {[
          [-12, -14],
          [12, 16],
          [0, 0],
        ].map(([dx, r], i) => (
          <g key={i} transform={`translate(${dx} 0) rotate(${r} 50 96)`}>
            <path
              d="M50 96C49 70 51 40 50 10"
              stroke="#7d8a5c"
              strokeWidth="1.6"
              fill="none"
            />
            {rng(8).map((j) => (
              <g key={j}>
                <ellipse
                  cx={45.5}
                  cy={14 + j * 6.4}
                  rx="4.4"
                  ry="3.4"
                  fill={g}
                  transform={`rotate(-28 45 ${14 + j * 6.4})`}
                />
                <ellipse
                  cx={54.5}
                  cy={17 + j * 6.4}
                  rx="4.4"
                  ry="3.4"
                  fill={g}
                  transform={`rotate(28 54 ${17 + j * 6.4})`}
                />
              </g>
            ))}
          </g>
        ))}
      </>
    ),
    honey: () => (
      <>
        <path
          d="M50 4C62 30 80 46 80 66C80 84 66 96 50 96C34 96 20 84 20 66C20 46 38 30 50 4Z"
          fill={g}
        />
        <path
          d="M34 60C30 72 36 84 46 87"
          stroke="#fff"
          strokeOpacity=".55"
          strokeWidth="4"
          fill="none"
          strokeLinecap="round"
        />
        <circle cx="58" cy="52" r="3" fill="#fff" opacity=".35" />
      </>
    ),
    cloud: () => (
      <>
        {rng(5).map((i) => (
          <circle
            key={i}
            cx={50 + Math.sin(i * 2) * 8}
            cy={50 + Math.cos(i * 2.3) * 6}
            r={42 - i * 7}
            fill={color}
            opacity={0.13 + i * 0.07}
          />
        ))}
        {rng(4).map((i) => (
          <path
            key={'w' + i}
            d={`M${18 + i * 4} ${40 + i * 8}C${36} ${30 + i * 8} ${56} ${54 + i * 6} ${82 - i * 4} ${42 + i * 7}`}
            stroke="#fff"
            strokeOpacity=".4"
            strokeWidth="1"
            fill="none"
          />
        ))}
      </>
    ),
    star: () => (
      <>
        {rng(8).map((i) => (
          <path
            key={i}
            d={petal(44, 0.26, (i * Math.PI) / 4)}
            fill={g}
            stroke={ln}
            strokeOpacity=".4"
            strokeWidth=".7"
          />
        ))}
        {rng(8).map((i) => {
          const [x, y] = pol(28, (i * Math.PI) / 4);
          return (
            <ellipse
              key={'s' + i}
              cx={x}
              cy={y}
              rx="3.4"
              ry="2.4"
              fill={mix(color, '#fff', 0.35)}
              transform={`rotate(${i * 45} ${x} ${y})`}
            />
          );
        })}
        <circle cx="50" cy="50" r="5" fill={dk} />
      </>
    ),
    root: () => (
      <>
        <path
          d="M14 60C10 44 28 40 36 46C36 30 52 22 58 36C66 26 84 28 82 44C92 50 88 66 74 66C66 80 48 84 42 72C32 78 18 74 14 60Z"
          fill={g}
        />
        <path
          d="M30 50C40 54 44 62 42 70M56 38C60 46 66 50 76 50M48 60C56 60 62 62 66 68"
          {...S}
        />
      </>
    ),
  };
  return (
    <svg viewBox="-4 -4 108 108" width={size} height={size} aria-hidden="true">
      <defs>
        <radialGradient id={'g' + id} cx=".34" cy=".28" r=".85">
          <stop offset="0" stopColor={hi} />
          <stop offset=".48" stopColor={color} />
          <stop offset="1" stopColor={dk} />
        </radialGradient>
      </defs>
      {draw[kind]()}
    </svg>
  );
}
