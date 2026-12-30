import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button, Callout, Text } from "@radix-ui/themes";
import { AlertCircle, CheckCircle } from "lucide-react";
import { useTeslaConfigMutation } from "./useTeslaConfig.ts";
import { trpc } from "./trpc.ts";
import { stepStyles as styles } from "../../../hostUi.ts";
import { normalizeKeyDomain } from "../shared/publicKeyDomain.ts";

interface DomainVerifyFormProps {
  wellKnownPath: string;
}

function VerifyResult(
  { verifyMutation }: {
    verifyMutation: ReturnType<
      typeof useMutation<unknown, Error, void, unknown>
    >;
  },
) {
  if (verifyMutation.isSuccess) {
    return (
      <Callout.Root color="green" size="1">
        <Callout.Icon>
          <CheckCircle size={14} />
        </Callout.Icon>
        <Callout.Text>Public key verified successfully.</Callout.Text>
      </Callout.Root>
    );
  }
  if (verifyMutation.isError) {
    return (
      <Callout.Root color="red" size="1">
        <Callout.Icon>
          <AlertCircle size={14} />
        </Callout.Icon>
        <Callout.Text>{verifyMutation.error.message}</Callout.Text>
      </Callout.Root>
    );
  }
  return null;
}

export function DomainVerifyForm({
  wellKnownPath,
}: DomainVerifyFormProps) {
  const [externalDomain, setExternalDomain] = useState("");
  const teslaMutation = useTeslaConfigMutation();
  const verifyHosting = trpc.plugin.vehicle.tesla.verifyPublicKeyHosting
    .useMutation();

  const normalizedDomain = normalizeKeyDomain(externalDomain);
  const publicKeyUrl = `${normalizedDomain}/${wellKnownPath}`;

  const verifyMutation = useMutation({
    mutationFn: async () => {
      // Save the domain to tesla_public_key_domain config before verifying
      const cleanDomain = normalizeKeyDomain(externalDomain);
      await teslaMutation.mutateAsync({
        teslaPublicKeyDomain: cleanDomain,
        teslaPublicKeyHosting: "custom",
      });
      setExternalDomain(cleanDomain);
      // The server fetches the key: hosts like fleetkey.net send no CORS
      // headers, so a browser fetch fails even when the key is served.
      await verifyHosting.mutateAsync();
    },
  });

  return (
    <>
      <div className={styles.fieldGroup}>
        <Text as="label" size="2" weight="medium">
          Domain where your key is hosted
        </Text>
        <Text as="p" size="1" color="gray">
          Just the base domain — the <code>{wellKnownPath}</code>{" "}
          path is added automatically.
        </Text>
        <input
          type="text"
          placeholder="https://example.com"
          value={externalDomain}
          onChange={(e: { target: { value: string } }) => {
            // Normalised on verify; trimming slashes here eats the "//" of "https://".
            setExternalDomain(e.target.value);
            verifyMutation.reset();
          }}
          style={{
            padding: "0.5rem 0.75rem",
            borderRadius: "var(--radius-2)",
            border: "1px solid var(--gray-a6)",
            fontSize: "0.875rem",
            fontFamily: "var(--code-font-family)",
          }}
        />
        {externalDomain.trim() && (
          <Text as="p" size="1" color="gray" style={{ marginTop: "0.25rem" }}>
            Tesla will fetch: <code>{publicKeyUrl}</code>
          </Text>
        )}
      </div>

      <div className={styles.verifyRow}>
        <Button
          variant="soft"
          onClick={() => verifyMutation.mutate()}
          disabled={verifyMutation.isPending || !externalDomain.trim()}
        >
          {verifyMutation.isPending ? "Verifying..." : "Verify"}
        </Button>
        <VerifyResult verifyMutation={verifyMutation} />
      </div>
    </>
  );
}
