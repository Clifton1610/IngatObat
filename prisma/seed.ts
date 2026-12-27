/**
 * Seed: (re)creates ONLY the demo account (demo@ingatobat.test / demo12345)
 * with a profile, three medications and ~4 weeks of dose history.
 * Other users are never touched, so this is safe to run against production.
 *   npm run db:seed
 */
import { prisma } from "../lib/db";
import { DEMO_EMAIL, DEMO_PASSWORD, seedDemoAccount } from "../lib/demo";

seedDemoAccount(new Date())
  .then(({ doseEvents }) => console.log(`Seeded ${DEMO_EMAIL} / ${DEMO_PASSWORD} with 3 medications and ${doseEvents} past dose events.`))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
