import { prisma } from "@/lib/db";

export async function resetDb() {
  await prisma.doseStatusLog.deleteMany();
  await prisma.doseEvent.deleteMany();
  await prisma.pendingAction.deleteMany();
  await prisma.chatMessage.deleteMany();
  await prisma.pushSubscription.deleteMany();
  await prisma.medication.deleteMany();
  await prisma.profile.deleteMany();
  await prisma.session.deleteMany();
  await prisma.user.deleteMany();
}

export async function createUser(email = `u${Date.now()}${Math.random()}@test.local`, profile: Partial<{ allergies: string[]; intolerances: string[] }> = {}) {
  return prisma.user.create({
    data: {
      email,
      name: "Test",
      passwordHash: "x",
      profile: {
        create: {
          allergies: JSON.stringify(profile.allergies ?? []),
          intolerances: JSON.stringify(profile.intolerances ?? []),
        },
      },
    },
  });
}
