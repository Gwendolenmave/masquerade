import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const SESSION_ID = /^session_[A-Za-z0-9_-]{8,80}$/;

export class SessionStore {
  constructor(directory) {
    this.directory = directory;
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true });
  }

  pathFor(id) {
    if (!SESSION_ID.test(id)) throw new Error("Invalid session id.");
    return path.join(this.directory, `${id}.json`);
  }

  async save(session) {
    await this.initialize();
    const target = this.pathFor(session.id);
    const temporary = `${target}.tmp`;
    await writeFile(temporary, `${JSON.stringify(session, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
    await rename(temporary, target);
    return session;
  }

  async load(id) {
    try {
      return JSON.parse(await readFile(this.pathFor(id), "utf8"));
    } catch (error) {
      if (error?.code === "ENOENT") throw new Error("Session not found.");
      throw error;
    }
  }
}
