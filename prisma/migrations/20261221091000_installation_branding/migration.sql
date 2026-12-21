CREATE TABLE "InstallationBranding" (
  "id" INTEGER NOT NULL DEFAULT 1 PRIMARY KEY CHECK ("id" = 1),
  "revision" INTEGER NOT NULL DEFAULT 0,
  "name" VARCHAR(60),
  "accent" VARCHAR(7),
  "supportUrl" VARCHAR(500),
  "icon192" BYTEA,
  "icon512" BYTEA,
  CONSTRAINT "InstallationBranding_icons" CHECK (("icon192" IS NULL) = ("icon512" IS NULL))
);
