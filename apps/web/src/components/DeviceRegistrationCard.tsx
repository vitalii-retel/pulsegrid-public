import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  useToast,
} from "@pulsegrid/design-system";
import type {
  DeviceApiKeyCreated,
  DeviceDetail,
  WorkspaceRole,
} from "@pulsegrid/shared";
import { ApiError, pulseGridApi } from "../lib/api.js";
import { SecretKeyBanner } from "./SecretKeyBanner.js";

const DEVICE_KIND_SUGGESTIONS = [
  "ESP32-S3 Sensor",
  "Raspberry Pi",
  "Proxmox Host",
  "Linux Server",
  "Edge Gateway",
  "STM32 Node",
] as const;

const SLUG_REGEX = /^[a-z0-9][a-z0-9-_]{1,63}$/;

interface FieldErrors {
  name?: string;
  slug?: string;
  kind?: string;
}

export function slugifyDeviceName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function buildIngestCurlSnippet(plaintextKey?: string): string {
  const origin =
    typeof window !== "undefined" &&
    window.location?.origin &&
    window.location.origin !== "null"
      ? window.location.origin
      : "http://localhost:3001";
  const token = plaintextKey ?? "pg_dev_<your-device-key>";
  return `curl -X POST ${origin}/api/v1/ingest/telemetry \\
  -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"readings":[{"metric":"temperature_c","value":24.6,"unit":"°C"}]}'`;
}

function validateName(value: string): string | undefined {
  return value.trim() ? undefined : "Device name is required.";
}

function validateSlug(value: string): string | undefined {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return "Device slug is required.";
  if (!SLUG_REGEX.test(normalized)) {
    return "Use 2–64 lowercase letters, digits, hyphens, or underscores.";
  }
  return undefined;
}

function validateKind(value: string): string | undefined {
  return value.trim() ? undefined : "Hardware / kind is required.";
}

export interface DeviceRegistrationCardProps {
  workspaceId: string;
  role: WorkspaceRole;
  onCreated: (device: DeviceDetail) => void;
  onClose?: () => void;
}

export function DeviceRegistrationCard({
  workspaceId,
  role,
  onCreated,
  onClose,
}: DeviceRegistrationCardProps) {
  const { notify } = useToast();
  const isOwner = role === "OWNER";

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [kind, setKind] = useState("ESP32-S3 Sensor");
  const [location, setLocation] = useState("");
  const [generateKey, setGenerateKey] = useState(isOwner);
  const [busy, setBusy] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);

  const [createdDevice, setCreatedDevice] = useState<DeviceDetail | null>(null);
  const [createdKey, setCreatedKey] = useState<DeviceApiKeyCreated | null>(
    null,
  );

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    if (fieldErrors.name) {
      setFieldErrors((prev) => ({ ...prev, name: validateName(nextName) }));
    }
    if (!slugTouched) {
      const derivedSlug = slugifyDeviceName(nextName);
      setSlug(derivedSlug);
      if (fieldErrors.slug) {
        setFieldErrors((prev) => ({
          ...prev,
          slug: validateSlug(derivedSlug),
        }));
      }
    }
  };

  const resetForm = () => {
    setName("");
    setSlug("");
    setSlugTouched(false);
    setKind("ESP32-S3 Sensor");
    setLocation("");
    setFieldErrors({});
    setServerError(null);
    setCreatedDevice(null);
    setCreatedKey(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);

    const nextErrors: FieldErrors = {
      name: validateName(name),
      slug: validateSlug(slug),
      kind: validateKind(kind),
    };
    setFieldErrors(nextErrors);
    if (nextErrors.name || nextErrors.slug || nextErrors.kind) {
      return;
    }

    const trimmedName = name.trim();
    const normalizedSlug = slug.trim().toLowerCase();
    const trimmedKind = kind.trim();
    const trimmedLocation = location.trim();

    setBusy(true);
    try {
      const created = await pulseGridApi.createDevice(workspaceId, {
        name: trimmedName,
        slug: normalizedSlug,
        kind: trimmedKind,
        ...(trimmedLocation ? { location: trimmedLocation } : {}),
      });

      onCreated(created);
      setCreatedDevice(created);

      if (isOwner && generateKey) {
        try {
          const key = await pulseGridApi.createDeviceKey(
            workspaceId,
            created.id,
            { name: "Initial Ingest Key" },
          );
          setCreatedKey(key);
        } catch (keyErr) {
          notify({
            tone: "warn",
            title: "Device registered, but key generation failed",
            description:
              keyErr instanceof ApiError
                ? keyErr.message
                : "Generate a device key from the Device Detail page.",
          });
        }
      }

      notify({
        tone: "ok",
        title: "Device registered",
        description: `${created.name} (${created.slug}) is ready to receive HTTPS telemetry.`,
      });
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : "Failed to register device.";
      if (err instanceof ApiError && err.status === 409) {
        setFieldErrors((prev) => ({ ...prev, slug: message }));
      } else {
        setServerError(message);
      }
      notify({
        tone: "error",
        title: "Could not register device",
        description: message,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card variant="elevated">
      <CardHeader
        action={
          onClose ? (
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          ) : null
        }
      >
        <CardTitle>
          {createdDevice
            ? `Device Ready: ${createdDevice.name}`
            : "Register Real Device"}
        </CardTitle>
        <CardDescription>
          {createdDevice
            ? "Send HTTPS JSON readings using the scoped Bearer token below — data appears live via SSE."
            : "Connect an ESP32, Raspberry Pi, Proxmox host, or script via standard HTTPS JSON ingestion."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {createdDevice ? (
          <div className="device-onboard-result">
            <div className="hero-eyebrow">
              <Badge tone="ok" dot>
                Registered
              </Badge>
              <Badge tone="neutral">{createdDevice.kind}</Badge>
              <code className="pg-mono">{createdDevice.slug}</code>
            </div>

            {createdKey ? (
              <SecretKeyBanner plaintextKey={createdKey.plaintextKey} />
            ) : !isOwner ? (
              <Alert
                tone="info"
                title="Ask a workspace OWNER for a device API key"
                description="Device registered successfully. Generating pg_dev_* Bearer credentials requires the OWNER role."
              />
            ) : null}

            <div>
              <p
                className="section-desc"
                style={{ marginBottom: "var(--pg-space-2)" }}
              >
                Test live ingestion immediately from your device or terminal:
              </p>
              <pre className="code-block pg-mono">
                {buildIngestCurlSnippet(createdKey?.plaintextKey)}
              </pre>
            </div>

            <div className="device-form-footer">
              <Link
                to={`/devices/${createdDevice.id}`}
                className="pg-btn pg-btn--primary pg-btn--sm"
              >
                Open Device Detail →
              </Link>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={resetForm}
              >
                Register Another Device
              </Button>
            </div>
          </div>
        ) : (
          <form className="rule-create-form" onSubmit={handleSubmit} noValidate>
            <div className="device-form-grid">
              <Input
                label="Device Name"
                placeholder="e.g. Rack Intake ESP32"
                hint="Human-readable label shown on cards and alerts."
                value={name}
                error={fieldErrors.name}
                onChange={(e) => handleNameChange(e.target.value)}
                onBlur={() =>
                  setFieldErrors((prev) => ({
                    ...prev,
                    name: validateName(name),
                  }))
                }
                required
              />
              <Input
                label="Device Slug"
                placeholder="e.g. rack-intake-esp32"
                hint="Lowercase letters, digits, hyphens, or underscores."
                value={slug}
                error={fieldErrors.slug}
                onChange={(e) => {
                  const next = e.target.value;
                  setSlugTouched(true);
                  setSlug(next);
                  if (fieldErrors.slug) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      slug: validateSlug(next),
                    }));
                  }
                }}
                onBlur={() =>
                  setFieldErrors((prev) => ({
                    ...prev,
                    slug: validateSlug(slug),
                  }))
                }
                required
              />
              <div>
                <Input
                  label="Hardware / Kind"
                  list="pulsegrid-device-kind-suggestions"
                  placeholder="e.g. ESP32-S3 Sensor"
                  hint="Hardware model or host role."
                  value={kind}
                  error={fieldErrors.kind}
                  onChange={(e) => {
                    const next = e.target.value;
                    setKind(next);
                    if (fieldErrors.kind) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        kind: validateKind(next),
                      }));
                    }
                  }}
                  onBlur={() =>
                    setFieldErrors((prev) => ({
                      ...prev,
                      kind: validateKind(kind),
                    }))
                  }
                  required
                />
                <datalist id="pulsegrid-device-kind-suggestions">
                  {DEVICE_KIND_SUGGESTIONS.map((item) => (
                    <option key={item} value={item} />
                  ))}
                </datalist>
              </div>
              <Input
                label="Location / Zone (optional)"
                placeholder="e.g. Homelab Rack A"
                hint="Used to group devices in the Zone telemetry filter."
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>

            {isOwner ? (
              <label className="device-option-box">
                <input
                  type="checkbox"
                  checked={generateKey}
                  onChange={(e) => setGenerateKey(e.target.checked)}
                />
                <span className="device-option-box__body">
                  <span className="device-option-box__title">
                    Generate initial <code className="pg-mono">pg_dev_*</code>{" "}
                    API key immediately
                  </span>
                  <span className="device-option-box__desc">
                    Creates a scoped Bearer token and pre-fills a ready-to-run
                    HTTPS ingestion snippet right after registration.
                  </span>
                </span>
              </label>
            ) : null}

            {serverError ? (
              <Alert
                tone="error"
                title="Could not register device"
                description={serverError}
              />
            ) : null}

            <div className="device-form-footer">
              <Button type="submit" variant="primary" loading={busy}>
                {busy ? "Registering Device..." : "Register Device"}
              </Button>
              {onClose ? (
                <Button type="button" variant="ghost" onClick={onClose}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
