import { useEffect, useId, useRef, useState } from "react";
import { Button } from "antd";
import { useTranslation } from "react-i18next";
import { dyxzApi } from "../../api/modules/dyxz";
import type { LoginResult } from "../../api/modules/auth";
import { apiErrorMessage } from "../../utils/apiError";
import {
  dyxzScanResult,
  dyxzRequest,
  DyxzSdkError,
  loadDyxzSdk,
} from "./dyxzSdk";
import DyxzSmsLogin from "./DyxzSmsLogin";
import styles from "./DyxzLogin.module.less";

export default function DyxzLogin({
  onLogin,
}: {
  onLogin: (result: LoginResult) => Promise<void>;
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [scanned, setScanned] = useState(false);

  const stop = () => {
    generation.current += 1;
    clearTimeout(timer.current);
  };

  useEffect(
    () => () => {
      generation.current += 1;
      clearTimeout(timer.current);
    },
    [],
  );

  const scan = async () => {
    stop();
    const run = generation.current;
    setImage("");
    setError("");
    setScanned(false);
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const sdk = await loadDyxzSdk();
      if (generation.current !== run) return;
      // Own polling locally so closing, refreshing and unmounting cancel it.
      const qr = await dyxzRequest(
        sdk.LoginUtil.scanLogin({ mustcheck: false }),
      );
      if (generation.current !== run) return;
      if (
        qr.code !== 0 ||
        qr.type !== "image/png" ||
        typeof qr.data !== "string" ||
        !qr.token
      ) {
        throw new DyxzSdkError();
      }
      setImage(`data:image/png;base64,${qr.data}`);
      const expires = Date.now() + 120000;
      const poll = async () => {
        if (generation.current !== run) return;
        if (Date.now() >= expires) {
          setError(t("login.dyxz.expired"));
          return;
        }
        try {
          const result = await dyxzRequest(
            sdk.LoginUtil.scanCheckLogin({
              token: qr.token,
            }),
          );
          if (generation.current !== run) return;
          if (result.code !== 0) {
            setError(t("login.dyxz.expired"));
            return;
          }
          const state = dyxzScanResult(result.data);
          if (state.status === "scanned") setScanned(true);
          if (state.status === "complete") {
            const login = await dyxzApi.exchange(state.credential);
            if (generation.current !== run) return;
            dialog.current?.close();
            await onLogin(login);
            return;
          }
          timer.current = setTimeout(() => void poll(), 1500);
        } catch (err) {
          if (generation.current === run)
            setError(
              err instanceof DyxzSdkError
                ? t("login.dyxz.failed")
                : apiErrorMessage(err, t("login.dyxz.failed"), t),
            );
        }
      };
      timer.current = setTimeout(() => void poll(), 1500);
    } catch (err) {
      if (generation.current === run)
        setError(
          err instanceof DyxzSdkError
            ? t("login.dyxz.failed")
            : apiErrorMessage(err, t("login.dyxz.failed"), t),
        );
    }
  };

  return (
    <div className={styles.root}>
      <p>{t("login.dyxz.title")}</p>
      <div className={styles.actions}>
        <DyxzSmsLogin onLogin={onLogin} />
        <Button onClick={() => void scan()}>{t("login.dyxz.scan")}</Button>
      </div>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className={styles.dialog}
        onCancel={stop}
        onClose={stop}
      >
        <h1 id={titleId}>{t("login.dyxz.title")}</h1>
        <p>{t("login.dyxz.hint")}</p>
        {image && (
          <img
            width={200}
            height={200}
            src={image}
            alt={t("login.dyxz.scan")}
          />
        )}
        <p role="status">{scanned ? t("login.dyxz.scanned") : ""}</p>
        {error && <p role="alert">{error}</p>}
        <div className={styles.actions}>
          <Button onClick={() => void scan()}>{t("login.dyxz.refresh")}</Button>
          <Button
            autoFocus
            onClick={() => {
              stop();
              dialog.current?.close();
            }}
          >
            {t("login.dyxz.close")}
          </Button>
        </div>
      </dialog>
    </div>
  );
}
