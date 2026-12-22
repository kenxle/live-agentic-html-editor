/*
 * read-when: Changing the generated list the Library size tests and browser spec run against.
 */

export interface BigOptions {
  readonly reviews: number;
  readonly sessions: number;
  readonly legacy: number;
}

export interface BigReview {
  id: string;
  title: string;
  display_name: string;
  file: string;
  folder: string;
  path_hint: string;
  project_path: string;
  project: string;
  last: string;
  waiting: number;
  total: number;
  counts_as_of: string;
  openable: string;
  kind: string;
  starred: boolean;
}

export interface BigSession {
  id: string;
  name: string | null;
  custom_name: string | null;
  projects: string[];
  watching: { session: string; name: string; state: string; last_active: string } | null;
  away: null;
  last: string;
  reviews: BigReview[];
}

export interface BigList {
  attached: { session: string; name: string; watching: boolean; closed: boolean };
  notice: null;
  state_dir: null;
  launch: { direct: boolean; host: null };
  sessions: BigSession[];
}

export const BIG_NOW: number = Date.parse("2026-09-28T16:00:00.000Z");

const DEFAULTS: BigOptions = { reviews: 7200, sessions: 171, legacy: 1800 };
const PROJECTS = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"];
const WORDS = ["brief", "plan", "notes", "report", "figure", "draft", "review", "spec", "guide", "index"];

export function bigList(options: BigOptions = DEFAULTS): BigList {
  let seed = 20261222;
  const random = (below: number): number => {
    seed = (seed * 48271) % 2147483647;
    return seed % below;
  };
  const pick = (from: readonly string[]): string => from[random(from.length)] ?? "";
  const ago = (): string => new Date(BIG_NOW - random(30 * 24 * 60) * 60000).toISOString();

  const review = (n: number, project: string, legacy: boolean): BigReview => {
    const title = pick(WORDS) + " " + pick(WORDS) + " " + String(n);
    const last = ago();
    return {
      id: "r_big" + String(n),
      title,
      display_name: title,
      file: "d" + String(n) + ".html",
      folder: "f" + String(random(50)),
      path_hint: "~/projects/" + project + "/docs",
      project_path: "docs/d" + String(n) + ".html",
      project,
      last,
      waiting: random(40) === 0 ? 1 + random(3) : 0,
      total: random(12),
      counts_as_of: last,
      openable: random(20) === 0 ? "missing" : "yes",
      kind: legacy ? "legacy" : "static",
      starred: random(100) === 0
    };
  };

  const ordinary = options.legacy > 0 ? options.sessions - 1 : options.sessions;
  const sizes: number[] = [];
  for (let i = 0; i < ordinary; i += 1) sizes.push(Math.floor((options.reviews - options.legacy) / ordinary));
  let left = options.reviews - options.legacy - sizes.reduce((a, b) => a + b, 0);
  for (let i = 0; left > 0; i += 1, left -= 1) sizes[i % sizes.length] = (sizes[i % sizes.length] ?? 0) + 1;

  let n = 0;
  const sessions: BigSession[] = sizes.map((size, i) => {
    const project = pick(PROJECTS);
    const reviews: BigReview[] = [];
    for (let k = 0; k < size; k += 1) reviews.push(review((n += 1), project, false));
    const id = "s_big" + String(i);
    const name = "session " + String(i);
    return {
      id,
      name,
      custom_name: null,
      projects: [project],
      watching: i % 9 === 0 ? { session: id, name, state: "working", last_active: new Date(BIG_NOW - 30000).toISOString() } : null,
      away: null,
      last: reviews.map((r) => r.last).sort().at(-1) ?? ago(),
      reviews
    };
  });
  if (options.legacy > 0) {
    const reviews: BigReview[] = [];
    for (let k = 0; k < options.legacy; k += 1) reviews.push(review((n += 1), pick(PROJECTS), true));
    sessions.push({ id: "legacy", name: null, custom_name: null, projects: PROJECTS.slice(), watching: null, away: null, last: ago(), reviews });
  }
  return { attached: { session: "s_index", name: "document index", watching: true, closed: false }, notice: null, state_dir: null, launch: { direct: false, host: null }, sessions };
}
