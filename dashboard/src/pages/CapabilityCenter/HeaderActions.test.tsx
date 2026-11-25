import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  CapabilityHeaderActions,
  CapabilityHeaderContext,
} from "./HeaderActions";

describe("capability header", () => {
  it("renders inline outside the center", () => {
    render(
      <CapabilityHeaderActions resource="experts">
        <button>Search</button>
      </CapabilityHeaderActions>,
    );
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
  });
  it("only portals actions belonging to the active resource", () => {
    const header = document.createElement("div");
    const { rerender } = render(
      <CapabilityHeaderContext.Provider
        value={{ element: header, resource: "experts" }}
      >
        <CapabilityHeaderActions resource="experts">
          <button>Search experts</button>
        </CapabilityHeaderActions>
        <CapabilityHeaderActions resource="skills">
          <button>Search skills</button>
        </CapabilityHeaderActions>
      </CapabilityHeaderContext.Provider>,
    );
    expect(
      within(header).getByRole("button", { name: "Search experts" }),
    ).toBeTruthy();
    expect(within(header).queryByText("Search skills")).toBeNull();
    rerender(
      <CapabilityHeaderContext.Provider
        value={{ element: header, resource: "skills" }}
      >
        <CapabilityHeaderActions resource="experts">
          <button>Search experts</button>
        </CapabilityHeaderActions>
        <CapabilityHeaderActions resource="skills">
          <button>Search skills</button>
        </CapabilityHeaderActions>
      </CapabilityHeaderContext.Provider>,
    );
    expect(within(header).queryByText("Search experts")).toBeNull();
    expect(
      within(header).getByRole("button", { name: "Search skills" }),
    ).toBeTruthy();
  });
});
