import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  // Migrations run as the schema owner (migration role). The app itself connects
  // with DATABASE_URL, which in production is the restricted runtime role.
  datasource: {
    url: process.env.MIGRATE_DATABASE_URL ?? env("DATABASE_URL"),
  },
});
