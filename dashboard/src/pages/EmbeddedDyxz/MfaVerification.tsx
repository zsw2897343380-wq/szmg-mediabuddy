import { useState } from "react";
import { Button, Input, Modal, Select } from "antd";
import { useTranslation } from "react-i18next";
import {
  authApi,
  type LoginResponse,
  type MfaChallengeResponse,
  type MfaMethod,
} from "../../api/modules/auth";
import { webauthnGet } from "../../utils/webauthn";
import { apiErrorMessage } from "../../utils/apiError";

export default function MfaVerification({
  challenge,
  onComplete,
  onCancel,
}: {
  challenge: MfaChallengeResponse;
  onComplete: (result: LoginResponse) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [method, setMethod] = useState<MfaMethod>(challenge.methods[0]);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function verify() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const credential =
        method === "webauthn"
          ? await webauthnGet(
              await authApi.mfaPasskeyOptions(challenge.mfa_token),
            )
          : undefined;
      onComplete(
        await authApi.mfaVerify({
          mfa_token: challenge.mfa_token,
          method,
          code: code.trim(),
          credential,
        }),
      );
    } catch (e) {
      setError(apiErrorMessage(e, t("login.mfaFailed"), t));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open title={t("login.mfaTitle")} onCancel={onCancel} footer={null}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void verify();
        }}
      >
        <Select
          aria-label={t("login.mfaTitle")}
          value={method}
          onChange={setMethod}
          options={challenge.methods.map((value) => ({
            value,
            label: t(
              value === "webauthn"
                ? "login.mfaUsePasskey"
                : value === "recovery"
                ? "login.mfaRecovery"
                : "login.mfaTotp",
            ),
          }))}
        />
        {method !== "webauthn" && (
          <>
            <label htmlFor="embedded-mfa-code">{t("login.mfaVerify")}</label>
            <Input
              id="embedded-mfa-code"
              value={code}
              autoComplete="one-time-code"
              onChange={(e) => setCode(e.target.value)}
            />
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <Button
          htmlType="submit"
          type="primary"
          loading={busy}
          disabled={method !== "webauthn" && !code.trim()}
        >
          {t("login.mfaVerify")}
        </Button>
      </form>
    </Modal>
  );
}
