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
