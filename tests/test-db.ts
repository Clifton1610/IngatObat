/** The Postgres database the test suite uses. It is emptied between tests. */
export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://ingat:ingat@localhost:5432/ingatobat_test";

/** Refuse to run against anything that does not look like a test database. */
export function assertTestDatabase(url: string) {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/test/i.test(name)) {
    throw new Error(`Refusing to run tests against database "${name}": its name must contain "test" (tests delete all rows).`);
  }
}
