import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Input,
  Select,
  useToast,
} from "@pulsegrid/design-system";
import {
  hasMinimumWorkspaceRole,
  type DeviceCommandDetail,
  type DeviceCommandType,
  type DeviceDetail,
  type WorkspaceRole,
} from "@pulsegrid/shared";
import { ApiError, pulseGridApi } from "../lib/api.js";

const COMMAND_TYPE_OPTIONS: Array<{ value: DeviceCommandType; label: string }> = [
  { value: "REBOOT", label: "REBOOT — Restart device firmware/host" },
  { value: "SET_INTERVAL", label: "SET_INTERVAL — Change telemetry interval" },
  { value: "PING", label: "PING — Verify command queue round-trip" },
  { value: "SET_LED", label: "SET_LED — Control hardware status LED" },
  { value: "SYNC_CONFIG", label: "SYNC_CONFIG — Pull latest device config" },
];

export interface CommandDispatchFormProps {
  workspaceId: string;
  role: WorkspaceRole;
  devices: readonly DeviceDetail[];
  fixedDeviceId?: string;
  onDispatched?: (command: DeviceCommandDetail) => void;
}

export function CommandDispatchForm({
  workspaceId,
  role,
  devices,
  fixedDeviceId,
  onDispatched,
}: CommandDispatchFormProps) {
  const { notify } = useToast();
  const canOperate = hasMinimumWorkspaceRole(role, "OPERATOR");

  const [selectedDeviceId, setSelectedDeviceId] = useState(
    () => fixedDeviceId ?? devices[0]?.id ?? "",
  );
  const [commandType, setCommandType] = useState<DeviceCommandType>("REBOOT");
  const [intervalSeconds, setIntervalSeconds] = useState("10");
  const [ledState, setLedState] = useState<"ON" | "OFF" | "BLINK">("BLINK");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const effectiveDeviceId = fixedDeviceId
    ? fixedDeviceId
    : devices.some((d) => d.id === selectedDeviceId)
      ? selectedDeviceId
      : (devices[0]?.id ?? "");

  if (!canOperate) {
    return (
      <Alert
        tone="info"
        title="Read-only role (VIEWER)"
        description="Command dispatch requires OPERATOR or OWNER permissions in this workspace."
      />
    );
  }

  if (devices.length === 0 && !fixedDeviceId) {
    return (
      <p className="section-desc">
        Register at least one device in this workspace to dispatch remote
        commands.
      </p>
    );
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!effectiveDeviceId) return;
    setFormError(null);

    let payload: Record<string, unknown> | undefined;
    if (commandType === "SET_INTERVAL") {
      const parsed = Number(intervalSeconds);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3600) {
        setFormError("Interval must be a whole number between 1 and 3600 seconds.");
        return;
      }
      payload = { intervalSeconds: parsed };
    } else if (commandType === "SET_LED") {
      payload = { state: ledState };
    } else if (reason.trim()) {
      payload = { reason: reason.trim() };
    }

    setBusy(true);
    try {
      const created = await pulseGridApi.enqueueDeviceCommand(
        workspaceId,
        effectiveDeviceId,
        {
          type: commandType,
          ...(payload ? { payload } : {}),
        },
      );
      setReason("");
      onDispatched?.(created);
      notify({
        tone: "ok",
        title: `Command queued: ${created.type}`,
        description: `Queued for ${created.deviceName ?? created.deviceId}. Devices receive it on next telemetry POST or poll.`,
      });
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Failed to queue command.";
      setFormError(message);
      notify({
        tone: "error",
        title: "Command dispatch failed",
        description: message,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="command-dispatch-form" onSubmit={handleSubmit} noValidate>
      <div className="command-dispatch-grid">
        {!fixedDeviceId ? (
          <Select
            label="Target Device"
            value={effectiveDeviceId}
            onChange={(e) => setSelectedDeviceId(e.target.value)}
            options={devices.map((d) => ({
              value: d.id,
              label: `${d.name} (${d.slug})`,
            }))}
          />
        ) : null}

        <Select
          label="Command Type"
          value={commandType}
          onChange={(e) => {
            setCommandType(e.target.value as DeviceCommandType);
            setFormError(null);
          }}
          options={COMMAND_TYPE_OPTIONS}
        />

        {commandType === "SET_INTERVAL" ? (
          <Input
            label="Interval (seconds)"
            type="number"
            min={1}
            max={3600}
            step={1}
            value={intervalSeconds}
            onChange={(e) => setIntervalSeconds(e.target.value)}
            hint="Integer between 1 and 3600 seconds"
            required
          />
        ) : commandType === "SET_LED" ? (
          <Select
            label="LED State"
            value={ledState}
            onChange={(e) =>
              setLedState(e.target.value as "ON" | "OFF" | "BLINK")
            }
            options={[
              { value: "ON", label: "ON — Solid" },
              { value: "OFF", label: "OFF — Dark" },
              { value: "BLINK", label: "BLINK — Locate device" },
            ]}
          />
        ) : (
          <Input
            label="Operator Reason (optional)"
            placeholder="e.g. Post-thermal spike reset"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </div>

      {formError ? (
        <Alert tone="error" title="Invalid command" description={formError} />
      ) : null}

      <div className="command-dispatch-actions">
        <Button type="submit" variant="primary" disabled={busy || !effectiveDeviceId}>
          {busy ? "Queuing Command..." : `Queue ${commandType} Command`}
        </Button>
      </div>
    </form>
  );
}
