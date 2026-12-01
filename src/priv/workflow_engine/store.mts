import {createHash, randomUUID} from "node:crypto";
import {mkdir, open, readFile, readdir, rename, stat, unlink} from "node:fs/promises";
import {dirname, join} from "node:path";
import {Invalid, validate} from "./definition.mts";
import type {Instance} from "./engine.mts";

export class Unavailable extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

export function ticketId(id: unknown): string {
  if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id)) {
    throw new Invalid("invalid tracker ticket ID");
  }
  return id;
}

export function key(id: string) {
  return createHash("sha256").update(id).digest("hex");
}

export async function files(directory: string, extension: string) {
  try {
    return (await readdir(directory)).filter(name => name.endsWith(extension)).sort();
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

export async function definition(directory: string, id: unknown, parse: (source: string) => Promise<unknown>) {
  if (typeof id !== "string" || !/^[a-z][a-z0-9_-]{0,39}$/.test(id)) {
    throw new Invalid("invalid definition name");
  }
  const filename = join(directory, id + ".yaml");
  const info = await stat(filename);
  if (!info.isFile() || info.size > 128_000) throw new Invalid("invalid definition file or file size");
  const source = await readFile(filename);
  if (source.length > 128_000) throw new Invalid("invalid definition file size");
  const parsed = validate(await parse(source.toString("utf8")));
  if (parsed.id !== id) throw new Invalid("definition ID must match filename");
  return parsed;
}

export async function read(root: string, id: string): Promise<Instance> {
  const value = JSON.parse(await readFile(join(root, id + ".json"), "utf8"));
  if (value?.version !== 1 || !Array.isArray(value.attempts) || !value.current ||
      typeof value.current !== "object" || Array.isArray(value.current) || !value.ticket || !Array.isArray(value.events) ||
      !Array.isArray(value.definition?.stages)) {
    throw new Unavailable("unsupported_workflow_version");
  }
  return value;
}

async function syncDirectory(path: string) {
  const directory = await open(path, "r");
  try {
    await directory.sync();
  } catch (error) {
    // Some supported hosts do not allow fsync on a directory.
    if (!["EINVAL", "ENOTSUP", "EOPNOTSUPP", "EBADF"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  } finally {
    await directory.close();
  }
}

export async function write(root: string, id: string, instance: Instance) {
  if (await mkdir(root, {recursive: true, mode: 0o700}) !== undefined) {
    await syncDirectory(dirname(root));
  }
  const path = join(root, id + ".json");
  const temp = path + "." + randomUUID() + ".tmp";
  const file = await open(temp, "wx", 0o600);
  try {
    try {
      await file.writeFile(JSON.stringify(instance));
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, path);
    await syncDirectory(root);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}
