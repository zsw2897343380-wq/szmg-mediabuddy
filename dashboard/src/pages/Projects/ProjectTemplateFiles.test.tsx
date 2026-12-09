import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { workspaceApi } from "../../api/modules/workspace";
import type { ProjectTemplate } from "../../api/modules/projects";
import ProjectTemplateFiles from "./ProjectTemplateFiles";

vi.mock("../../api/modules/workspace", () => ({
  workspaceApi: { readWorkspaceFile: vi.fn(), createWorkspaceFile: vi.fn() },
}));
vi.mock("../../components/Markdown/LazyMarkdown", () => ({
  default: ({ content }: { content: string }) => <div>{content}</div>,
}));

const template: ProjectTemplate = {
  id: "testing",
  locale: "en",
  name: "QA",
  description: "QA",
  instructions: "Instructions",
  starter: "Read project/examples/sample.md",
  files: [
    { path: "project/README.md", content: "Template guide" },
    { path: "project/examples/sample.md", content: "Sample" },
  ],
};

describe("ProjectTemplateFiles", () => {
  beforeEach(() => vi.resetAllMocks());

  it("previews samples without accessing any project workspace", async () => {
    render(<ProjectTemplateFiles template={template} />);
    expect(await screen.findByText("Template guide")).toBeVisible();
    expect(workspaceApi.readWorkspaceFile).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "projects.saveFile" }),
    ).not.toBeInTheDocument();
  });

  it("reads actual workspace content, preserves failed edits, and retries saving", async () => {
    const user = userEvent.setup();
    vi.mocked(workspaceApi.readWorkspaceFile).mockResolvedValue({
      path: "project/README.md",
      content: "User guide",
    });
    vi.mocked(workspaceApi.createWorkspaceFile)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ path: "project/README.md", size: 6 });
    render(<ProjectTemplateFiles template={template} projectId="p1" canEdit />);
    await user.click(
      await screen.findByRole("button", { name: "projects.editFile" }),
    );
    const editor = await screen.findByRole("textbox", {
      name: "projects.previewFile",
    });
    expect(editor).toHaveValue("User guide");
    fireEvent.change(editor, { target: { value: "Edited" } });
    expect(screen.getByRole("combobox")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "projects.saveFile" }));
    expect(await screen.findByText("projects.fileSaveFailed")).toBeVisible();
    expect(editor).toHaveValue("Edited");
    await user.click(screen.getByRole("button", { name: "projects.saveFile" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "projects.fileSaved",
    );
    expect(workspaceApi.createWorkspaceFile).toHaveBeenLastCalledWith(
      "p1",
      "project/README.md",
      "Edited",
    );
  });

  it("discards late reads from a previously opened project", async () => {
    let finishOld!: (value: { path: string; content: string }) => void;
    vi.mocked(workspaceApi.readWorkspaceFile)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishOld = resolve;
          }),
      )
      .mockResolvedValueOnce({
        path: "project/README.md",
        content: "Second project",
      });
    const view = render(
      <ProjectTemplateFiles template={template} projectId="p1" />,
    );
    view.rerender(<ProjectTemplateFiles template={template} projectId="p2" />);
    expect(await screen.findByText("Second project")).toBeVisible();
    await act(async () =>
      finishOld({ path: "project/README.md", content: "Old secret" }),
    );
    expect(screen.queryByText("Old secret")).not.toBeInTheDocument();
  });

  it("shows read failures without substituting template text and can retry", async () => {
    const user = userEvent.setup();
    vi.mocked(workspaceApi.readWorkspaceFile)
      .mockRejectedValueOnce(new Error("missing"))
      .mockResolvedValueOnce({
        path: "project/README.md",
        content: "Restored file",
      });
    const onStart = vi.fn();
    render(
      <ProjectTemplateFiles
        template={template}
        projectId="p1"
        onStart={onStart}
      />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "projects.fileLoadFailed",
    );
    expect(screen.queryByText("Template guide")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "projects.downloadFile" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "common.retry" }));
    expect(await screen.findByText("Restored file")).toBeVisible();
    await user.click(
      screen.getByRole("button", { name: "projects.startExample" }),
    );
    await waitFor(() => expect(onStart).toHaveBeenCalledWith(template.starter));
  });
});
