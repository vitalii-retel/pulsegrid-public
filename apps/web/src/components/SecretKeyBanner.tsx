import { useEffect, useRef, useState } from "react";
import { Alert, Button, useToast } from "@pulsegrid/design-system";

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below
    }
  }

  if (typeof document === "undefined") {
    return false;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function SecretKeyBanner({ plaintextKey }: { plaintextKey: string }) {
  const { notify } = useToast();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const isCopied = copiedKey === plaintextKey;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(plaintextKey);
    if (ok) {
      setCopiedKey(plaintextKey);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
      }, 2000);
      notify({
        tone: "ok",
        title: "API key copied",
        description: "The plaintext device key has been copied to your clipboard.",
      });
    } else {
      notify({
        tone: "error",
        title: "Copy failed",
        description: "Select and copy the key manually from the banner.",
      });
    }
  };

  return (
    <div className="secret-banner">
      <Alert
        tone="warn"
        title="Copy this device API key now — it will never be shown again"
        description={plaintextKey}
        action={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleCopy}
          >
            {isCopied ? "Copied!" : "Copy Key"}
          </Button>
        }
      />
    </div>
  );
}
