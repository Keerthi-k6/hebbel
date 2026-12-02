export const CURRENT_VERSION = 1;

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/** Step n upgrades version n to n+1. Empty while the contract is at version 1. */
const STEPS: Record<number, Migration> = {};

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MigrationError";
  }
}

/**
 * Upgrades stored data from its version to `to`. Throws MigrationError for data
 * with no version, an unknown or newer version, or a missing step.
 * A new stored field needs a new contract version and a step here.
 */
export function migrate(raw: unknown, to: number = CURRENT_VERSION): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new MigrationError("stored state is not an object");
  }
  let data = raw as Record<string, unknown>;
  let version = data.version;
  if (!Number.isInteger(version) || (version as number) < 1) {
    throw new MigrationError("stored state has no valid version");
  }
  if ((version as number) > to) {
    throw new MigrationError(
      `stored state is version ${String(version)}, newer than ${to}`,
    );
  }
  while ((version as number) < to) {
    const step = STEPS[version as number];
    if (!step) throw new MigrationError(`no migration from ${String(version)}`);
    data = step(data);
    version = (version as number) + 1;
    data = { ...data, version };
  }
  return data;
}
