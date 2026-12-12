/** Credentials and server configuration must never be inherited by child tools. */
export function toolEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};

  for (const key of ["PATH", "HOME", "TZ", "LANG", "LC_ALL", "TMPDIR"]) {
    if (source[key] !== undefined) env[key] = source[key];
  }

  return env;
}
