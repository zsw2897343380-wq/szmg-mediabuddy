import { useEffect, useId, useRef, useState } from "react";
import { Button, Input } from "antd";
import { useTranslation } from "react-i18next";
import type { LoginResult } from "../../api/modules/auth";
import { dyxzApi } from "../../api/modules/dyxz";
import { apiErrorMessage } from "../../utils/apiError";
import {
  dyxzCredential,
  dyxzRequest,
  DyxzSdkError,
  loadDyxzSdk,
} from "./dyxzSdk";
import styles from "./DyxzLogin.module.less";

export default function DyxzSmsLogin({
  onLogin,
}: {
  onLogin: (result: LoginResult) => Promise<void>;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [captcha, setCaptcha] = useState<{
    captchaKey: string;
    imageBase64: string;
  }>();
  const [captchaCode, setCaptchaCode] = useState("");

  const stop = () => {
    generation.current += 1;
    inFlight.current = false;
    setBusy(false);
  };

  useEffect(
    () => () => {
      generation.current += 1;
    },
    [],
  );
  useEffect(() => {
    if (!remaining) return;
    const timer = setTimeout(() => setRemaining(remaining - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  const request = async (action: "send" | "login" | "captcha") => {
    if (inFlight.current || (action === "send" && remaining > 0)) return;
    if (!/^1[2-9]\d{9}$/.test(mobile)) {
      setError(t("login.dyxz.invalidMobile"));
      return;
    }
    if (!agreed) {
      setError(t("login.dyxz.agreementRequired"));
      return;
    }
    if (action === "login" && !code.trim()) {
      setError(t("login.dyxz.enterCode"));
      return;
    }
    if (action === "send" && captcha && !captchaCode.trim()) {
      setError(t("login.dyxz.enterCaptcha"));
      return;
    }
    const run = generation.current;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const sdk = await loadDyxzSdk();
      if (generation.current !== run) return;
      if (action === "captcha" || (action === "send" && !captcha)) {
        const required =
          action === "captcha"
            ? true
            : await dyxzRequest(
                sdk.AuthUtil.getCaptchaRequired({ mobile, verifyType: "sms" }),
              );
        if (generation.current !== run) return;
        if (required !== true && required.status !== "ok")
          throw new Error(required.msg || t("login.dyxz.failed"));
        if (required === true || required.imageCaptchaRequired) {
          const result = await dyxzRequest(sdk.AuthUtil.fCCI());
          if (generation.current !== run) return;
          if (
            result.status !== "ok" ||
            !result.data?.captchaKey ||
            !result.data.imageBase64
          )
            throw new Error(result.msg || t("login.dyxz.failed"));
          setCaptcha(result.data);
          setCaptchaCode("");
          return;
        }
      }
      if (action === "send") {
        const result = await dyxzRequest(
          sdk.AuthUtil.sendYSMS({
            mobile,
            verifyCode: captchaCode.trim(),
            captchaKey: captcha?.captchaKey || "",
          }),
        );
        if (generation.current !== run) return;
        if (result.status !== "ok")
          throw new Error(result.msg || t("login.dyxz.failed"));
        setRemaining(60);
        setSent(true);
        setCaptcha(undefined);
        setCaptchaCode("");
      } else {
        const result = await dyxzRequest(
          sdk.AuthUtil.loginYSMS({ mobile, code: code.trim(), bl: false }),
        );
        if (generation.current !== run) return;
        if (result.status !== "ok")
          throw new Error(result.msg || t("login.dyxz.failed"));
        const login = await dyxzApi.exchange(dyxzCredential(result.data));
        if (generation.current !== run) return;
        dialog.current?.close();
        await onLogin(login);
      }
    } catch (err) {
      if (generation.current === run)
        setError(
          err instanceof DyxzSdkError
            ? t("login.dyxz.failed")
            : apiErrorMessage(err, t("login.dyxz.failed"), t),
        );
    } finally {
      if (generation.current === run) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  };

  return (
    <>
      <Button
        onClick={() => {
          stop();
          setError("");
          dialog.current?.showModal();
        }}
      >
        {t("login.dyxz.sms")}
      </Button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby={titleId}
        onCancel={stop}
        onClose={stop}
      >
        <h1 id={titleId}>{t("login.dyxz.sms")}</h1>
        <form
          className={styles.smsForm}
          onSubmit={(event) => {
            event.preventDefault();
            void request("login");
          }}
        >
          <label htmlFor={`${titleId}-mobile`}>
            {t("login.dyxz.mobile")}
            <Input
              id={`${titleId}-mobile`}
              autoFocus
              type="tel"
              autoComplete="tel-national"
              inputMode="tel"
              required
              pattern="1[2-9][0-9]{9}"
              maxLength={11}
              value={mobile}
              disabled={busy}
              onChange={(event) => {
                setMobile(event.target.value);
                setCode("");
                setCaptcha(undefined);
                setCaptchaCode("");
                setSent(false);
              }}
            />
          </label>
          {captcha && (
            <>
              <label htmlFor={`${titleId}-captcha`}>
                {t("login.dyxz.captcha")}
                <Input
                  id={`${titleId}-captcha`}
                  value={captchaCode}
                  autoComplete="off"
                  required
                  disabled={busy}
                  onChange={(event) => setCaptchaCode(event.target.value)}
                />
              </label>
              <Button
                className={styles.captchaButton}
                disabled={busy}
                onClick={() => void request("captcha")}
              >
                <img
                  height={50}
                  src={captcha.imageBase64}
                  alt={t("login.dyxz.refreshCaptcha")}
                />
              </Button>
            </>
          )}
          <label htmlFor={`${titleId}-code`}>
            {t("login.dyxz.code")}
            <Input
              id={`${titleId}-code`}
              value={code}
              autoComplete="one-time-code"
              inputMode="numeric"
              required
              disabled={busy}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <label htmlFor={`${titleId}-agreement`}>
            <span>
              <input
                id={`${titleId}-agreement`}
                type="checkbox"
                checked={agreed}
                required
                disabled={busy}
                onChange={(event) => setAgreed(event.target.checked)}
              />{" "}
              {t("login.dyxz.agree")}{" "}
              <a
                href="https://www.sztv.com.cn/ysz/APPfwxx/28035521.shtml"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("login.dyxz.protocol")}
              </a>
            </span>
          </label>
          <p role="status">{sent ? t("login.dyxz.sent") : ""}</p>
          {error && <p role="alert">{error}</p>}
          <div className={styles.actions}>
            <Button
              loading={busy}
              disabled={remaining > 0}
              onClick={() => void request("send")}
            >
              {remaining
                ? t("login.dyxz.resend", { seconds: remaining })
                : t("login.dyxz.send")}
            </Button>
            <Button type="primary" htmlType="submit" loading={busy}>
              {t("login.dyxz.submit")}
            </Button>
            <Button
              onClick={() => {
                stop();
                dialog.current?.close();
              }}
            >
              {t("login.dyxz.close")}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}
