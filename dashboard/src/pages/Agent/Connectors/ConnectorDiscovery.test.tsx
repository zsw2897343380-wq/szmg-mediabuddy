import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  ConnectorCatalogEntry,
  ConnectorInstance,
} from "../../../api/modules/connectors";
import { MemoryRouter } from "react-router-dom";
import { isDyxzEmbedded } from "../../../api/embeddedSession";
vi.mock("../../../api/embeddedSession", () => ({
  isDyxzEmbedded: vi.fn(() => false),
}));
import ConnectorDiscovery from "./ConnectorDiscovery";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("./connectorDefs", () => ({ ConnectorLogo: () => <span /> }));
const entry = {
  kind: "docs",
  name: "Documents",
  description: "Find documents",
  phase: "available",
} as ConnectorCatalogEntry;
const instance = (overrides: Partial<ConnectorInstance> = {}) =>
  ({
    instance_id: "one",
    kind: "custom-mcp",
    display_name: "My server",
    status: "active",
    owner_user_id: 1,
    can_manage: true,
    ...overrides,
  }) as ConnectorInstance;
const props = () => ({
  catalog: [entry],
  instances: [],
  loading: false,
  canCustom: true,
  canConnect: true,
  userId: 1,
  onCustom: vi.fn(),
  onRefresh: vi.fn(),
  onConfigure: vi.fn(),
  onEditCustom: vi.fn(),
});

describe("connector discovery", () => {
  it("shows company accounts as read-only even for their creator", () => {
    render(
      <ConnectorDiscovery
        {...props()}
        instances={[instance({ company: true })]}
      />,
    );
    expect(screen.getByText("sharedConnectors.badge")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /My server/ })).toBeDisabled();
  });
  it("allows managing an owned instance without exposing the catalog tab", () => {
    const p = props();
    const own = instance({ kind: "docs", display_name: "Owned docs" });
    render(<ConnectorDiscovery {...p} showCatalog={false} instances={[own]} />);
    expect(screen.queryByRole("button", { name: /Documents/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Owned docs/ }));
    expect(p.onConfigure).toHaveBeenCalledWith(entry, own);
  });
  it("searches catalog and real instances, and opens main configuration", () => {
    const p = props();
    render(<ConnectorDiscovery {...p} instances={[instance()]} />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "documents" },
    });
    expect(screen.queryByRole("button", { name: /My server/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Documents/ }));
    expect(p.onConfigure).toHaveBeenCalledWith(entry, null);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "my server" },
    });
    fireEvent.click(screen.getByRole("button", { name: /My server/ }));
    expect(p.onEditCustom).toHaveBeenCalledWith(instance());
  });
  it("does not edit shared custom instances or non-manageable catalog instances", () => {
    const p = props();
    render(
      <ConnectorDiscovery
        {...p}
        instances={[
          instance({ owner_user_id: 2 }),
          instance({
            instance_id: "two",
            kind: "docs",
            display_name: "Shared docs",
            can_manage: false,
          }),
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: /My server/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Shared docs/ })).toBeDisabled();
    expect(p.onConfigure).not.toHaveBeenCalled();
    expect(p.onEditCustom).not.toHaveBeenCalled();
  });
  it("hides custom actions without permission and disables unavailable catalog entries", () => {
    render(
      <ConnectorDiscovery
        {...props()}
        canCustom={false}
        catalog={[{ ...entry, phase: "coming_soon" }]}
        instances={[instance()]}
      />,
    );
    expect(screen.queryByText("connectors.tabCustom")).toBeNull();
    expect(screen.getByRole("button", { name: /Documents/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /My server/ })).toBeDisabled();
  });
});

it("opens connector details first on H5", async () => {
  vi.mocked(isDyxzEmbedded).mockReturnValue(true);
  try {
    const p = props();
    render(
      <MemoryRouter>
        <ConnectorDiscovery {...p} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Documents/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "Find documents",
    );
    expect(p.onConfigure).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("embedded.connect"));
    expect(p.onConfigure).toHaveBeenCalledWith(entry, null);
  } finally {
    vi.mocked(isDyxzEmbedded).mockReturnValue(false);
  }
});

it("lets an H5 guest browse details without offering authorization", async () => {
  vi.mocked(isDyxzEmbedded).mockReturnValue(true);
  try {
    const p = props();
    render(
      <MemoryRouter>
        <ConnectorDiscovery
          {...p}
          canConnect={false}
          canCustom={false}
          catalog={[{ ...entry, auth_hint: "Configure account" }]}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Documents/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      "Find documents",
    );
    expect(screen.queryByText("embedded.connect")).toBeNull();
    expect(screen.queryByText("Configure account")).toBeNull();
    expect(screen.queryByText("connectors.tabCustom")).toBeNull();
    expect(p.onConfigure).not.toHaveBeenCalled();
  } finally {
    vi.mocked(isDyxzEmbedded).mockReturnValue(false);
  }
});
