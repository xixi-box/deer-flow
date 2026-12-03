import { afterEach, beforeEach, expect, test, rs } from "@rstest/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import { ChannelsSettingsPage } from "@/components/workspace/settings/channels-settings-page";
import {
  connectChannelProvider,
  disconnectChannelConnection,
  disconnectChannelProvider,
  listChannelConnections,
  listChannelProviders,
} from "@/core/channels/api";
import type {
  ChannelConnectResponse,
  ChannelConnection,
  ChannelProvider,
} from "@/core/channels/types";
import { enUS } from "@/core/i18n/locales/en-US";

rs.mock("@/core/channels/api", () => ({
  configureChannelProvider: rs.fn(),
  connectChannelProvider: rs.fn(),
  disconnectChannelConnection: rs.fn(),
  disconnectChannelProvider: rs.fn(),
  listChannelConnections: rs.fn(),
  listChannelProviders: rs.fn(),
}));
rs.mock("@/core/i18n/hooks", () => ({ useI18n: () => ({ t: enUS }) }));

function provider(overrides: Partial<ChannelProvider> = {}): ChannelProvider {
  return {
    provider: "slack",
    display_name: "Slack",
    enabled: true,
    configured: true,
    connectable: true,
    auth_mode: "binding_code",
    connection_status: "connected",
    credential_fields: [
      {
        name: "bot_token",
        label: "Bot token",
        type: "password",
        required: true,
      },
    ],
    ...overrides,
  };
}

function connection(
  id: string,
  status: "connected" | "pending" | "revoked" = "connected",
  workspace = id,
): ChannelConnection {
  return {
    id,
    provider: "slack",
    status,
    external_account_name: workspace,
    scopes: [],
    metadata: {},
  };
}

function minted(code = "new-code"): ChannelConnectResponse {
  return {
    provider: "slack",
    mode: "binding_code",
    code,
    instruction: `Send /connect ${code}`,
    expires_in: 600,
  };
}

function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const element = () => (
    <QueryClientProvider client={client}>
      <ChannelsSettingsPage />
    </QueryClientProvider>
  );
  return render(element());
}

beforeEach(() => {
  rs.mocked(listChannelProviders).mockResolvedValue({
    enabled: true,
    providers: [provider()],
  });
  rs.mocked(listChannelConnections).mockResolvedValue([
    connection("workspace-a", "connected", "Workspace A"),
  ]);
  rs.mocked(connectChannelProvider).mockResolvedValue(minted());
  rs.mocked(disconnectChannelConnection).mockResolvedValue(undefined);
  rs.mocked(disconnectChannelProvider).mockResolvedValue(provider());
});

afterEach(() => {
  cleanup();
  rs.useRealTimers();
  rs.resetAllMocks();
  rs.restoreAllMocks();
});

test("lists each connected account and unlinks only the chosen connection", async () => {
  rs.mocked(listChannelConnections).mockResolvedValue([
    connection("workspace-a", "connected", "Workspace A"),
    connection("workspace-b", "connected", "Workspace B"),
  ]);
  mount();

  const unlinkButtons = await screen.findAllByRole("button", {
    name: "Unlink my account",
  });
  expect(unlinkButtons).toHaveLength(2);
  expect(screen.getByText("Workspace A")).toBeTruthy();
  expect(screen.getByText("Workspace B")).toBeTruthy();

  rs.mocked(listChannelConnections).mockResolvedValue([
    connection("workspace-b", "connected", "Workspace B"),
  ]);
  fireEvent.click(unlinkButtons[0]!);

  await waitFor(() =>
    expect(disconnectChannelConnection).toHaveBeenCalledExactlyOnceWith(
      "workspace-a",
    ),
  );
  expect(disconnectChannelProvider).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.queryByText("Workspace A")).toBeNull());
  expect(screen.getByText("Workspace B")).toBeTruthy();
});

test("offers a fresh attempt while another workspace is connected and waits for the new one", async () => {
  rs.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  mount();
  await act(() => rs.advanceTimersByTimeAsync(1));

  expect(screen.getByRole("button", { name: "Add connection" })).toBeTruthy();
  expect(screen.getByText("Workspace A")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Add connection" }));
  await act(() => rs.advanceTimersByTimeAsync(1));

  expect(connectChannelProvider).toHaveBeenCalledExactlyOnceWith("slack");
  expect(screen.getByText("/connect new-code")).toBeTruthy();

  // The poll sees only workspace A, which belongs to the previous binding.
  await act(() => rs.advanceTimersByTimeAsync(2000));
  expect(screen.getByText("/connect new-code")).toBeTruthy();
  expect(screen.queryByText("Slack is connected")).toBeNull();

  rs.mocked(listChannelConnections).mockResolvedValue([
    connection("workspace-a", "connected", "Workspace A"),
    connection("workspace-b", "connected", "Workspace B"),
  ]);
  await act(() => rs.advanceTimersByTimeAsync(2000));

  expect(screen.getByText("Slack is connected")).toBeTruthy();
  expect(screen.getByText("Workspace A")).toBeTruthy();
  expect(screen.getByText("Workspace B")).toBeTruthy();
});

test("offers operator actions when a running bot has no personal row", async () => {
  rs.mocked(listChannelConnections).mockResolvedValue([]);
  mount();
  await screen.findByText("Slack");

  expect(screen.getByRole("button", { name: "Add connection" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Disable channel" })).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Unlink my account" }),
  ).toBeNull();
});

test("asks before disabling a channel for everyone", async () => {
  const confirm = rs.spyOn(window, "confirm").mockReturnValue(false);
  mount();
  await screen.findByText("Slack");

  expect(screen.getByRole("button", { name: "Disable channel" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Disable channel" }));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(disconnectProviderMutationCalls()).toBe(0);

  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByRole("button", { name: "Disable channel" }));
  await waitFor(() => expect(disconnectProviderMutationCalls()).toBe(1));
});

function disconnectProviderMutationCalls(): number {
  return rs.mocked(disconnectChannelProvider).mock.calls.length;
}
