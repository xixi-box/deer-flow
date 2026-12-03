"use client";

import {
  AlertCircleIcon,
  CheckCircle2Icon,
  LoaderCircleIcon,
  PlugIcon,
  UnplugIcon,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import {
  useConfigureChannelProvider,
  useChannelConnections,
  useChannelProviders,
  useConnectChannelProvider,
  useDisconnectChannelConnection,
  useDisconnectChannelProvider,
} from "@/core/channels/hooks";
import {
  closeConnectWindow,
  openConnectUrl,
  prepareConnectWindow,
} from "@/core/channels/open-connect-url";
import {
  channelProviderName,
  providerCanConnect,
  providerCanEditRuntimeConfig,
  providerNeedsRuntimeConfig,
} from "@/core/channels/provider-state";
import type { ChannelConnection, ChannelProvider } from "@/core/channels/types";
import { useI18n } from "@/core/i18n/hooks";
import { cn } from "@/lib/utils";

import { ChannelBindingCodeDialog } from "../channels/channel-binding-code-dialog";
import { ChannelProviderIcon } from "../channels/channel-provider-icon";
import { ChannelRuntimeConfigDialog } from "../channels/channel-runtime-config-dialog";
import { ChannelScheduledUpdates } from "../channels/channel-scheduled-updates";

import { SettingsSection } from "./settings-section";

function getProviderDescription(
  provider: ChannelProvider,
  descriptions: Record<string, string>,
): string {
  return descriptions[provider.provider] ?? provider.display_name;
}

function getConnectionLabel(connection: ChannelConnection): string | null {
  const account = connection.external_account_name;
  const workspace = connection.workspace_name;
  if (account && workspace) {
    return `${account} · ${workspace}`;
  }
  return account ?? workspace ?? connection.external_account_id ?? null;
}

function getStatusLabel(
  provider: ChannelProvider,
  connection: ChannelConnection | undefined,
  t: ReturnType<typeof useI18n>["t"],
): string {
  if (!provider.enabled) {
    return t.channels.disabled;
  }
  if (!provider.configured) {
    return t.channels.unconfigured;
  }
  if (provider.unavailable_reason) {
    return t.channels.unavailableShort;
  }
  const status = connection?.status ?? provider.connection_status;
  if (status === "connected") {
    return t.channels.connected;
  }
  if (status === "pending") {
    return t.channels.pending;
  }
  if (status === "revoked") {
    return t.channels.revoked;
  }
  return t.channels.notConnected;
}

function getConnectionStatusLabel(
  connection: ChannelConnection,
  t: ReturnType<typeof useI18n>["t"],
): string {
  if (connection.status === "connected") {
    return t.channels.connected;
  }
  if (connection.status === "pending") {
    return t.channels.pending;
  }
  if (connection.status === "revoked") {
    return t.channels.revoked;
  }
  return t.channels.notConnected;
}

function getProviderUnavailableReason(
  provider: ChannelProvider,
  t: ReturnType<typeof useI18n>["t"],
): string | undefined {
  if (provider.unavailable_reason) {
    return provider.unavailable_reason;
  }
  if (!provider.enabled) {
    return t.channels.disabled;
  }
  if (!provider.configured) {
    return t.channels.unconfigured;
  }
  return provider.unavailable_reason ?? undefined;
}

function ChannelProviderItem({
  provider,
  connections,
}: {
  provider: ChannelProvider;
  connections: ChannelConnection[];
}) {
  const { t } = useI18n();
  const connectMutation = useConnectChannelProvider();
  const configureMutation = useConfigureChannelProvider();
  const disconnectConnectionMutation = useDisconnectChannelConnection();
  const disconnectProviderMutation = useDisconnectChannelProvider();
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupStep, setSetupStep] = useState<"setup" | "binding">("setup");
  const [bindingOpen, setBindingOpen] = useState(false);
  const openSetup = () => {
    setSetupStep("setup");
    setSetupOpen(true);
  };
  const runtimeAvailable = provider.configured && !provider.unavailable_reason;
  const connectedConnections = connections.filter(
    (connection) => connection.status === "connected",
  );
  const representativeConnection =
    connectedConnections[0] ??
    connections.find((connection) => connection.status !== "revoked") ??
    connections[0];
  const isConnected =
    runtimeAvailable &&
    (connectedConnections.length > 0 ||
      provider.connection_status === "connected");
  const canEditRuntimeConfig = providerCanEditRuntimeConfig(provider);
  const canConnect =
    provider.connectable ?? (provider.enabled && provider.configured);
  const isConnecting =
    (connectMutation.isPending &&
      connectMutation.variables === provider.provider) ||
    (configureMutation.isPending &&
      configureMutation.variables?.provider === provider.provider);
  const isDisconnectingProvider =
    disconnectProviderMutation.isPending &&
    disconnectProviderMutation.variables === provider.provider;
  const statusLabel = getStatusLabel(provider, representativeConnection, t);
  const unavailableReason = getProviderUnavailableReason(provider, t);
  const providerName = channelProviderName(provider, t);

  const unlinkConnection = (connection: ChannelConnection) => {
    void disconnectConnectionMutation
      .mutateAsync(connection.id)
      .then(() => {
        toast.success(t.channels.revoked);
      })
      .catch((error) => {
        toast.error(
          error instanceof Error ? error.message : t.channels.unavailable,
        );
      });
  };

  const disableProvider = () => {
    if (!window.confirm(t.channels.disableConfirm(providerName))) return;
    void disconnectProviderMutation
      .mutateAsync(provider.provider)
      .then(() => {
        toast.success(t.channels.revoked);
      })
      .catch((error) => {
        toast.error(
          error instanceof Error ? error.message : t.channels.unavailable,
        );
      });
  };

  const startConnect = (
    connectProvider: ChannelProvider,
    preparedWindow?: Window | null,
  ) => {
    if (connectProvider.provider === "wechat") {
      closeConnectWindow(preparedWindow ?? null);
      setSetupStep(connectProvider.configured ? "binding" : "setup");
      setSetupOpen(true);
      return;
    }
    // The command stays in a dialog with copy and expiry, not a passing toast.
    if (connectProvider.auth_mode === "binding_code") {
      closeConnectWindow(preparedWindow ?? null);
      setBindingOpen(true);
      return;
    }
    const connectWindow =
      preparedWindow !== undefined
        ? preparedWindow
        : connectProvider.auth_mode === "deep_link"
          ? prepareConnectWindow()
          : null;
    void connectMutation
      .mutateAsync(connectProvider.provider)
      .then((result) => {
        if (result.url) {
          openConnectUrl(result.url, connectWindow);
          return;
        }
        closeConnectWindow(connectWindow);
        toast.success(result.instruction);
      })
      .catch((error) => {
        closeConnectWindow(connectWindow);
        toast.error(
          error instanceof Error ? error.message : t.channels.unavailable,
        );
      });
  };

  return (
    <>
      <Item variant="outline" className="w-full items-start">
        <ItemMedia variant="icon" className="bg-background">
          <ChannelProviderIcon
            provider={provider.provider}
            className="size-5"
          />
        </ItemMedia>
        <ItemContent className="min-w-0">
          <ItemTitle className="w-full">
            <span className="truncate">{providerName}</span>
            <Badge
              variant={isConnected ? "default" : "outline"}
              className={cn(!isConnected && "text-muted-foreground")}
            >
              {isConnected ? <CheckCircle2Icon /> : <AlertCircleIcon />}
              {statusLabel}
            </Badge>
          </ItemTitle>
          <ItemDescription className="line-clamp-none">
            {getProviderDescription(provider, t.channels.descriptions)}
            {!isConnected && provider.unavailable_reason
              ? ` ${provider.unavailable_reason}`
              : ""}
          </ItemDescription>
          {connections.length > 0 ? (
            <ul className="mt-2 flex w-full flex-col gap-1.5">
              {connections.map((connection) => {
                const isUnlinking =
                  disconnectConnectionMutation.isPending &&
                  disconnectConnectionMutation.variables === connection.id;
                return (
                  <li
                    key={connection.id}
                    className="flex w-full items-center gap-2 rounded-md border px-2 py-1"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm">
                      {getConnectionLabel(connection) ?? connection.id}
                    </span>
                    <Badge
                      variant={
                        connection.status === "connected"
                          ? "default"
                          : "outline"
                      }
                      className={cn(
                        connection.status !== "connected" &&
                          "text-muted-foreground",
                      )}
                    >
                      {getConnectionStatusLabel(connection, t)}
                    </Badge>
                    {connection.status !== "revoked" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 px-2"
                        disabled={isUnlinking}
                        onClick={() => unlinkConnection(connection)}
                      >
                        {isUnlinking ? (
                          <LoaderCircleIcon className="animate-spin" />
                        ) : (
                          <UnplugIcon />
                        )}
                        {t.channels.unlink}
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          <ChannelScheduledUpdates
            provider={provider}
            connected={isConnected}
            className="mt-1"
          />
        </ItemContent>
        <ItemActions className="ml-auto">
          {provider.configured && canEditRuntimeConfig ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isConnecting || isDisconnectingProvider}
              onClick={openSetup}
            >
              {isConnecting ? (
                <LoaderCircleIcon className="animate-spin" />
              ) : (
                <PlugIcon />
              )}
              {t.channels.modify}
            </Button>
          ) : null}
          {isConnected ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isDisconnectingProvider}
              onClick={disableProvider}
            >
              {isDisconnectingProvider ? (
                <LoaderCircleIcon className="animate-spin" />
              ) : (
                <UnplugIcon />
              )}
              {t.channels.disableChannel}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            disabled={isConnecting}
            title={unavailableReason}
            onClick={() => {
              if (providerNeedsRuntimeConfig(provider)) {
                openSetup();
                return;
              }

              if (!canConnect) {
                toast.error(unavailableReason ?? t.channels.unavailable);
                return;
              }

              startConnect(provider);
            }}
          >
            {isConnecting ? (
              <LoaderCircleIcon className="animate-spin" />
            ) : (
              <PlugIcon />
            )}
            {isConnected
              ? t.channels.addConnection
              : representativeConnection?.status === "revoked"
                ? t.channels.reconnect
                : t.channels.connect}
          </Button>
        </ItemActions>
      </Item>
      <ChannelRuntimeConfigDialog
        onConfigured={() => {
          setSetupOpen(false);
        }}
        provider={provider}
        initialStep={setupStep}
        open={setupOpen}
        submitting={configureMutation.isPending}
        onOpenChange={setSetupOpen}
        onSubmit={(submitProvider, values) => {
          const connectWindow =
            submitProvider.auth_mode === "deep_link"
              ? prepareConnectWindow()
              : null;
          return configureMutation
            .mutateAsync({ provider: submitProvider.provider, values })
            .then((updated) => {
              if (updated.provider === "wechat") return updated;
              setSetupOpen(false);
              if (providerCanConnect(updated)) {
                startConnect(updated, connectWindow);
                return;
              }
              closeConnectWindow(connectWindow);
              toast.success(t.channels.connected);
            })
            .catch((error) => {
              closeConnectWindow(connectWindow);
              toast.error(
                error instanceof Error ? error.message : t.channels.unavailable,
              );
            });
        }}
      />
      <ChannelBindingCodeDialog
        provider={provider}
        open={bindingOpen}
        onOpenChange={setBindingOpen}
      />
    </>
  );
}

export function ChannelsSettingsPage() {
  const { t } = useI18n();
  const {
    enabled,
    providers,
    isLoading: providersLoading,
    error: providersError,
  } = useChannelProviders();
  const {
    connections,
    isLoading: connectionsLoading,
    error: connectionsError,
  } = useChannelConnections();
  const isLoading = providersLoading || connectionsLoading;
  const error = providersError ?? connectionsError;
  const visibleProviders = providers.filter((provider) => provider.enabled);

  const connectionsByProvider = new Map<string, ChannelConnection[]>();
  for (const connection of connections) {
    const existing = connectionsByProvider.get(connection.provider);
    if (existing) {
      existing.push(connection);
    } else {
      connectionsByProvider.set(connection.provider, [connection]);
    }
  }

  return (
    <SettingsSection
      title={t.settings.channels.title}
      description={t.settings.channels.description}
    >
      {isLoading ? (
        <div className="text-muted-foreground text-sm">{t.common.loading}</div>
      ) : error ? (
        <div className="text-destructive text-sm">{t.channels.unavailable}</div>
      ) : !enabled ? (
        <div className="text-muted-foreground text-sm">
          {t.settings.channels.disabled}
        </div>
      ) : visibleProviders.length === 0 ? (
        <div className="text-muted-foreground text-sm">
          {t.settings.channels.disabled}
        </div>
      ) : (
        <div className="flex w-full flex-col gap-4">
          {visibleProviders.map((provider) => (
            <ChannelProviderItem
              key={provider.provider}
              provider={provider}
              connections={connectionsByProvider.get(provider.provider) ?? []}
            />
          ))}
        </div>
      )}
    </SettingsSection>
  );
}
