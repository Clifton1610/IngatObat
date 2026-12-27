import { execSync } from "node:child_process";
import { TEST_DATABASE_URL, assertTestDatabase } from "./test-db";

/** Bring the Postgres test database up to the current migrations before the suite. */
export default function setup() {
  assertTestDatabase(TEST_DATABASE_URL);
  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL, DATABASE_URL_UNPOOLED: TEST_DATABASE_URL },
    stdio: "pipe",
  });
}
