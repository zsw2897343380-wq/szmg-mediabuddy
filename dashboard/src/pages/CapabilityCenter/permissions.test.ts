import { expect, it } from "vitest";
import { pathPermissionKeys } from "../../utils/permissions";

it("allows the skills catalog for native skill-package readers without granting other pages", () => {
  expect(pathPermissionKeys("/skills")).toContain("skill_packages");
  expect(pathPermissionKeys("/personalization/skills")).not.toContain(
    "skill_packages",
  );
});
