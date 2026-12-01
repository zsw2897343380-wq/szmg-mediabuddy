import { describe, expect, it } from "vitest";
import type { SkillSpec } from "./useSkills";
import { hideUnpublishedBuiltinSkills } from "./useSkills";

function skill(slug: string, kind: SkillSpec["kind"]): SkillSpec {
  return {
    slug,
    name: slug,
    description: "",
    enabled: true,
    kind,
  };
}

describe("hideUnpublishedBuiltinSkills", () => {
  it("keeps personal skills and only published built-in skills", () => {
    expect(
      hideUnpublishedBuiltinSkills(
        [
          skill("published-default", "builtin"),
          skill("hidden-default", "builtin"),
          skill("my-skill", "workspace"),
          skill("package-skill", "package"),
        ],
        [
          {
            slug: "published-default",
            published: true,
            source: "builtin",
          },
          {
            slug: "hidden-default",
            published: false,
            source: "builtin",
          },
          {
            slug: "upload-with-default-slug",
            published: true,
            source: "upload",
          },
        ],
      ).map((item) => item.slug),
    ).toEqual(["published-default", "my-skill", "package-skill"]);
  });

  it("fails closed for built-ins when the shared catalog is unavailable", () => {
    expect(
      hideUnpublishedBuiltinSkills(
        [skill("default-skill", "builtin"), skill("my-skill", "workspace")],
        [],
      ).map((item) => item.slug),
    ).toEqual(["my-skill"]);
  });
});
