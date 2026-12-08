import "server-only";
import { cache } from "react";
import { prisma } from "./db";
import { DEFAULT_LOCALE, type HospitalLocale } from "@/lib/format";

export const getSettings = cache(async () => {
  const s = await prisma.hospitalSetting.findUnique({ where: { id: 1 } });
  return (
    s ?? {
      id: 1,
      name: "Aura Multi Hospitality",
      shortName: "Aura",
      addressLine: null,
      phone: null,
      ...DEFAULT_LOCALE,
      updatedAt: new Date(),
    }
  );
});

export async function getLocale(): Promise<HospitalLocale> {
  const s = await getSettings();
  return { currency: s.currency, currencyLocale: s.currencyLocale, timezone: s.timezone };
}
