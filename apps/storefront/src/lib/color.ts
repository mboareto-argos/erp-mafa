const channels = (hex: string) =>
  [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16));

/** Mistura duas cores `#rrggbb`; `t` vai de 0 (a) a 1 (b). */
export function mix(a: string, b: string, t: number) {
  const target = channels(b);
  return `#${channels(a)
    .map((value, i) =>
      Math.round(value + (target[i] - value) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export function luminance(hex: string) {
  const [r, g, b] = channels(hex);
  return r * 0.3 + g * 0.59 + b * 0.11;
}
