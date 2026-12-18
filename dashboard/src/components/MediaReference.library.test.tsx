import { StrictMode, useLayoutEffect } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { ReferenceCard, useMediaReference } from "./MediaReference";
import { readReference } from "../utils/mediaReference";

const read = vi.hoisted(() => vi.fn());
vi.mock("../api/modules/projectLibrary", () => ({
  projectLibraryApi: { reference: read },
}));

function Draft({ userId }: { userId: number }) {
  const reference = useMediaReference(
    userId,
    () => {},
    false,
    undefined,
    "agent",
  );
  return (
    <>
      <output>{reference.format("review")}</output>
      {reference.card}
    </>
  );
}

it("stages library IDs under the originating account only", async () => {
  const entry = {
    pathname: "/chat/agent",
    state: {
      librarySources: { userId: 7, sources: [{ id: "one", name: "one.txt" }] },
    },
  };
  const view = (userId: number) => (
    <StrictMode>
      <MemoryRouter initialEntries={[entry]}>
        <Draft userId={userId} />
      </MemoryRouter>
    </StrictMode>
  );
  const { rerender } = render(view(7));
  expect(
    readReference(screen.getByRole("status").textContent!)?.snapshots[0],
  ).toMatchObject({ kind: "library", sourceId: "one" });
  rerender(view(8));
  expect(screen.getByRole("status").textContent).toBe("review");
});

it("keeps the project scope when citing a saved draft", () => {
  function NewChat() {
    const navigate = useNavigate();
    useLayoutEffect(() => {
      navigate("/chat/agent", { replace: true, state: null });
    }, [navigate]);
    return <Draft userId={7} />;
  }
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/chat/agent",
          state: {
            librarySources: {
              userId: 7,
              sources: [{ id: "f", name: "Draft.md", projectId: "p" }],
            },
          },
        },
      ]}
    >
      <NewChat />
    </MemoryRouter>,
  );
  expect(
    readReference(screen.getByRole("status").textContent!)?.snapshots[0],
  ).toMatchObject({ kind: "project", sourceId: "project-library:p:f" });
});

it("revalidates a bound file every time a historical reference opens", async () => {
  read
    .mockResolvedValueOnce({
      title: "new.txt",
      content: "latest",
      truncated: false,
    })
    .mockRejectedValueOnce(new Error("revoked"));
  render(
    <ReferenceCard
      snapshot={{
        kind: "project",
        sourceId: "project-library:p:i",
        title: "old.txt",
        fields: { text: "original" },
      }}
    />,
  );
  fireEvent.click(screen.getByText("old.txt"));
  const latest = screen.getByText("projectLibrary.latest");
  fireEvent.click(latest);
  await screen.findByText("latest");
  expect(read).toHaveBeenCalledWith("p", "i", expect.any(AbortSignal));
  fireEvent.click(screen.getByRole("button", { name: /close/i }));
  fireEvent.click(latest);
  await screen.findByText("mediaReference.failed");
  expect(screen.queryByText("latest")).toBeNull();
  expect(screen.getByText("original")).toBeInTheDocument();
});
