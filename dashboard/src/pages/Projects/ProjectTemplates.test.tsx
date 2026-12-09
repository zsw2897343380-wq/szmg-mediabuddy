import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { projectsApi, type ProjectTemplate } from "../../api/modules/projects";
import ProjectTemplates from "./ProjectTemplates";

vi.mock("../../api/modules/projects", () => ({
  projectsApi: { templates: vi.fn() },
}));
vi.mock("./ProjectTemplateFiles", () => ({
  default: ({ template }: { template: ProjectTemplate }) => (
    <p>{template.starter}</p>
  ),
}));

const templates = [
  "getting-started",
  "product",
  "research",
  "knowledge",
  "delivery",
  "testing",
].map((id) => ({
  id,
  locale: "zh",
  name: id,
  description: `${id} description`,
  instructions: `${id} instructions`,
  starter: `${id} starter`,
  files: [],
}));

describe("ProjectTemplates", () => {
  beforeEach(() => vi.resetAllMocks());

  it("opens all six starter kits and creates from the selected preview", async () => {
    const user = userEvent.setup();
    const create = vi.fn();
    vi.mocked(projectsApi.templates).mockResolvedValue(templates);
    render(<ProjectTemplates onCreate={create} />);
    for (const template of templates) {
      await user.click(
        await screen.findByRole("button", { name: template.name, exact: true }),
      );
      expect(screen.getByText(template.starter)).toBeVisible();
    }
    await user.click(
      screen.getByRole("button", { name: "projects.useTemplate" }),
    );
    expect(create).toHaveBeenCalledWith(templates[5]);
    await user.click(
      screen.getByRole("button", { name: "projects.closePreview" }),
    );
    expect(screen.queryByText(templates[5].starter)).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "testing", exact: true }),
    ).toHaveFocus();
  });

  it("retries a failed catalog load and does not offer creation without permission", async () => {
    const user = userEvent.setup();
    vi.mocked(projectsApi.templates)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(templates);
    render(<ProjectTemplates />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "projects.templateLoadFailed",
    );
    await user.click(screen.getByRole("button", { name: "common.retry" }));
    await user.click(
      await screen.findByRole("button", { name: "product", exact: true }),
    );
    await waitFor(() =>
      expect(screen.getByText("product starter")).toBeVisible(),
    );
    expect(
      screen.queryByRole("button", { name: "projects.useTemplate" }),
    ).not.toBeInTheDocument();
  });
});
