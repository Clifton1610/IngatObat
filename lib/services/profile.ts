import { prisma } from "../db";
import { cleanList, parseList, stringifyList } from "../lists";
import type { ProfileUpdateInput } from "../validation";

export interface ProfileView {
  age: number | null;
  sex: "male" | "female" | null;
  weightKg: number | null;
  allergies: string[];
  intolerances: string[];
  pregnancyStatus: "none" | "pregnant" | "breastfeeding" | "not_applicable" | null;
  missingFields: string[];
  updatedAt: string | null;
}

/** Indonesian labels for profile fields, used in missing-data warnings. */
export const PROFILE_FIELD_LABELS: Record<string, string> = {
  age: "usia",
  sex: "jenis kelamin",
  weightKg: "berat badan",
  pregnancyStatus: "status kehamilan/menyusui",
};

export function missingProfileFields(p: Pick<ProfileView, "age" | "sex" | "weightKg" | "pregnancyStatus">): string[] {
  const missing: string[] = [];
  if (p.age === null) missing.push("age");
  if (p.sex === null) missing.push("sex");
  if (p.weightKg === null) missing.push("weightKg");
  // Pregnancy status only matters when sex is female or unknown.
  if (p.pregnancyStatus === null && p.sex !== "male") missing.push("pregnancyStatus");
  return missing;
}

export async function getProfile(userId: string): Promise<ProfileView> {
  const p = await prisma.profile.findUnique({ where: { userId } });
  const base = {
    age: p?.age ?? null,
    sex: (p?.sex as ProfileView["sex"]) ?? null,
    weightKg: p?.weightKg ?? null,
    allergies: parseList(p?.allergies),
    intolerances: parseList(p?.intolerances),
    pregnancyStatus: (p?.pregnancyStatus as ProfileView["pregnancyStatus"]) ?? null,
    updatedAt: p?.updatedAt.toISOString() ?? null,
  };
  return { ...base, missingFields: missingProfileFields(base) };
}

export async function updateProfile(userId: string, input: ProfileUpdateInput): Promise<ProfileView> {
  const data = {
    age: input.age,
    sex: input.sex,
    weightKg: input.weightKg,
    allergies: stringifyList(cleanList(input.allergies)),
    intolerances: stringifyList(cleanList(input.intolerances)),
    // Pregnancy status does not apply to male profiles.
    pregnancyStatus: input.sex === "male" ? "not_applicable" : input.pregnancyStatus,
  };
  await prisma.profile.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  return getProfile(userId);
}
