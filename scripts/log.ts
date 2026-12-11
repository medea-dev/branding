// Tiny levelled logger. Level from --verbose/-v, --quiet/-q, or LOG_LEVEL.
// Logs go to stderr so stdout stays clean for anything piped.

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 } as const;
type Level = keyof typeof LEVELS;

const argv = process.argv;
const fromEnv = process.env.LOG_LEVEL?.toLowerCase() as Level | undefined;
const level: Level = argv.includes("--verbose") || argv.includes("-v")
  ? "debug"
  : argv.includes("--quiet") || argv.includes("-q")
    ? "warn"
    : fromEnv && fromEnv in LEVELS
      ? fromEnv
      : "info";

const tty = process.stderr.isTTY && !process.env.NO_COLOR;
const paint = (code: number, s: string) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const start = performance.now();
const stamp = () => paint(90, `${((performance.now() - start) / 1000).toFixed(2).padStart(6)}s`);

function emit(lvl: Level, tag: string, msg: string) {
  if (LEVELS[lvl] < LEVELS[level]) return;
  console.error(`${stamp()} ${tag} ${msg}`);
}

export const log = {
  level,
  debug: (msg: string) => emit("debug", paint(90, "·"), paint(90, msg)),
  info: (msg: string) => emit("info", paint(36, "›"), msg),
  warn: (msg: string) => emit("warn", paint(33, "⚠"), msg),
  error: (msg: string) => emit("error", paint(31, "✗"), msg),
  done: (msg: string) => emit("info", paint(32, "✓"), msg),

  /** Time a phase; logs its duration when it finishes. */
  async time<T>(label: string, fn: () => T | Promise<T>): Promise<T> {
    const t = performance.now();
    const out = await fn();
    emit("info", paint(36, "›"), `${label} ${paint(90, `(${ms(performance.now() - t)})`)}`);
    return out;
  },
};

export const dim = (s: string) => paint(90, s);
export const ms = (n: number) => (n < 1000 ? `${n.toFixed(0)}ms` : `${(n / 1000).toFixed(2)}s`);
export const bytes = (n: number) =>
  n < 1024 ? `${n}B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)}KB` : `${(n / 1024 ** 2).toFixed(1)}MB`;
