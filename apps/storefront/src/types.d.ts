import 'react';

// Variáveis CSS (`--a0`) em `style`.
declare module 'react' {
  interface CSSProperties {
    [variable: `--${string}`]: string | number | undefined;
  }
}
