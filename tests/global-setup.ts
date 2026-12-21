import { execSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";

/** Create a fresh SQLite test database (prisma/test.db) before the suite. */
export default function setup() {
  for (const suffix of ["", "-journal"]) rmSync(path.join(__dirname, "..", "prisma", `test.db${suffix}`), { force: true });
  execSync("npx prisma db push --skip-generate", {
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "ignore",
  });
}
