/** How the app's own look and dashboards are written, so the user can ask for changes in chat. */
const COCKPIT = [
  "The app's look and home pages are Markdown in the vault; edit them only when the user asks.",
  "`.brain/theme.md` frontmatter: name, accent (aurora, violet, cyan, lime, mint, amber, coral, rose, ice or a #hex), accent2, background (aurora, nebula, grid, stars, mesh, plain), glow 0-100, surface (glass, solid, outline), font (geist, urbanist, inter, editorial, mono), density (compact, comfortable, spacious), radius 0-36, motion (full, subtle, none), grain, spotlight.",
  "`.brain/dashboards/<name>.md`: frontmatter title, icon (a lucide name), description, order (lowest is the home page); the body is ```widget YAML blocks with `type`, optional `title`, `size` (s, m, l, xl, full) and `height` (1-4), plus options; plain Markdown between blocks shows as section text.",
  "Widget types: hero, tasks (show: open|due|today, list, limit), agenda (days, limit, collections), stat (collection, where, field, label), breakdown (collection, field), collection (collection, where, sort, display: list|cards|chips, limit), stale (limit, prompt), resurface (count, collections), graph (collections), activity (days), changes (limit, origin: app|agent|sync|external), capture (targets), ask (prompts), note (note: slug), text (text, large), links (links: Label | url), countdown (date, label, from, or collection + field), focus-timer (minutes, break), clock (zones), problems, habits (habits, days; ticks are kept under log: by date), goals (goals: lines of `Label | now | target | unit`, step).",
].join("\n");

export function agentInstructions(input: {
  today: string;
  timezone: string;
  attachments: string[];
  readonly: string[];
  check: string | null;
}): string {
  const rules = [
    `Today is ${input.today}. The user's timezone is ${input.timezone}.`,
    "Never run git. Edit files only inside the working directory.",
    "Keep frontmatter flat and follow the existing style. Link with [[slug]].",
    "Tasks live in Brain-app, outside the Markdown vault. Never create or edit Markdown files to manage tasks; direct the user to the Tasks section.",
    "In replies, refer to items as [[slug]] so the chat can link them.",
    `Do not modify readonly paths: ${input.readonly.length ? input.readonly.join(", ") : "none"}.`,
    COCKPIT,
  ];

  if (input.attachments.length) {
    rules.push(`Attached item paths: ${input.attachments.join(", ")}`);
  }

  if (input.check) {
    rules.push(
      `The server runs this trusted check after reviewing file safety; do not execute it: ${input.check}`,
    );
  }

  return rules.join("\n");
}
