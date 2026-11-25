import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  exchange: vi.fn(),
  onLogin: vi.fn(),
  sdk: {
    AuthUtil: {
      getCaptchaRequired: vi.fn(),
      fCCI: vi.fn(),
      sendYSMS: vi.fn(),
      loginYSMS: vi.fn(),
    },
    // These are actual published exports. There is no LoginUtil.loginPanel.
    LoginUtil: { scanLogin: vi.fn(), scanCheckLogin: vi.fn() },
  },
}));
vi.mock("./dyxzSdk", async (original) => ({
  ...(await original<typeof import("./dyxzSdk")>()),
  loadDyxzSdk: () => Promise.resolve(mocks.sdk),
}));
vi.mock("../../api/modules/dyxz", () => ({
  dyxzApi: { exchange: mocks.exchange },
}));

import DyxzLogin from "./DyxzLogin";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute("open");
      this.dispatchEvent(new Event("close"));
    },
  });
  mocks.sdk.LoginUtil.scanLogin.mockResolvedValue({
    code: 0,
    type: "image/png",
    token: "qr-session",
    data: "aW1hZ2U=",
  });
  mocks.sdk.LoginUtil.scanCheckLogin.mockResolvedValue({
    code: 0,
    data: "waiting",
  });
  mocks.sdk.AuthUtil.getCaptchaRequired.mockResolvedValue({
    status: "ok",
    imageCaptchaRequired: false,
  });
  mocks.sdk.AuthUtil.sendYSMS.mockResolvedValue({ status: "ok" });
  mocks.sdk.AuthUtil.loginYSMS.mockResolvedValue({
    status: "ok",
    data: {
      Token: "member-token",
      UserInfo: {
        Eszid: "member-login-name",
        MemberUid: "123456",
        Mobile: "13800138000",
      },
    },
  });
  mocks.exchange.mockResolvedValue({ access_token: "octop-token" });
  mocks.onLogin.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

async function click(name: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}
async function poll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1500);
  });
}
async function openSms() {
  render(<DyxzLogin onLogin={mocks.onLogin} />);
  await click("login.dyxz.sms");
  fireEvent.change(screen.getByLabelText("login.dyxz.mobile"), {
    target: { value: "13800138000" },
  });
  fireEvent.click(screen.getByRole("checkbox"));
}

describe("First Scene QR login", () => {
  it("continues from waiting through scaned until confirmation returns credentials", async () => {
    mocks.sdk.LoginUtil.scanCheckLogin
      .mockResolvedValueOnce({ code: 0, data: "waiting" })
      .mockResolvedValueOnce({ code: 0, data: "scaned" })
      .mockResolvedValueOnce({
        code: 0,
        data: JSON.stringify({
          Token: "member-token",
          UserInfo: { Eszid: 123456 },
        }),
      });
    render(<DyxzLogin onLogin={mocks.onLogin} />);
    await click("login.dyxz.scan");
    await poll();
    await poll();
    expect(screen.getByRole("status")).toHaveTextContent("login.dyxz.scanned");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.exchange).not.toHaveBeenCalled();
    await poll();
    expect(mocks.exchange).toHaveBeenCalledExactlyOnceWith({
      token: "member-token",
      uid: "123456",
    });
    expect(mocks.onLogin).toHaveBeenCalledWith({ access_token: "octop-token" });
    await poll();
    expect(mocks.sdk.LoginUtil.scanCheckLogin).toHaveBeenCalledTimes(3);
  });

  it("ignores a credential arriving after the QR dialog was closed", async () => {
    let finish!: (value: unknown) => void;
    mocks.sdk.LoginUtil.scanCheckLogin.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<DyxzLogin onLogin={mocks.onLogin} />);
    await click("login.dyxz.scan");
    await poll();
    await click("login.dyxz.close");
    await act(async () => {
      finish({ code: 0, data: { token: "late", uid: "uid" } });
    });
    await poll();
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(mocks.sdk.LoginUtil.scanCheckLogin).toHaveBeenCalledTimes(1);
  });

  it("shows a readable failure for an unexpected scan response", async () => {
    mocks.sdk.LoginUtil.scanCheckLogin.mockResolvedValue({
      code: 0,
      data: "expired",
    });
    render(<DyxzLogin onLogin={mocks.onLogin} />);
    await click("login.dyxz.scan");
    await poll();
    expect(screen.getByRole("alert")).toHaveTextContent("login.dyxz.failed");
    expect(mocks.exchange).not.toHaveBeenCalled();
  });
});

describe("First Scene SMS login", () => {
  it("uses the published object-parameter APIs, then exchanges verified credentials only", async () => {
    await openSms();
    await click("login.dyxz.send");
    expect(mocks.sdk.AuthUtil.getCaptchaRequired).toHaveBeenCalledWith({
      mobile: "13800138000",
      verifyType: "sms",
    });
    expect(mocks.sdk.AuthUtil.sendYSMS).toHaveBeenCalledExactlyOnceWith({
      mobile: "13800138000",
      verifyCode: "",
      captchaKey: "",
    });
    expect(
      screen.getByRole("button", { name: "login.dyxz.resend" }),
    ).toBeDisabled();
    fireEvent.change(screen.getByLabelText("login.dyxz.code"), {
      target: { value: "123456" },
    });
    await act(async () => {
      fireEvent.submit(
        screen.getByLabelText("login.dyxz.code").closest("form")!,
      );
    });
    expect(mocks.sdk.AuthUtil.loginYSMS).toHaveBeenCalledExactlyOnceWith({
      mobile: "13800138000",
      code: "123456",
      bl: false,
    });
    expect(mocks.exchange).toHaveBeenCalledExactlyOnceWith({
      token: "member-token",
      uid: "123456",
    });
    expect(mocks.onLogin).toHaveBeenCalledTimes(1);
  });

  it("requires the upstream image challenge before sending an SMS", async () => {
    mocks.sdk.AuthUtil.getCaptchaRequired.mockResolvedValue({
      status: "ok",
      imageCaptchaRequired: true,
    });
    mocks.sdk.AuthUtil.fCCI.mockResolvedValue({
      status: "ok",
      data: {
        captchaKey: "challenge",
        imageBase64: "data:image/png;base64,aW1hZ2U=",
      },
    });
    await openSms();
    await click("login.dyxz.send");
    expect(mocks.sdk.AuthUtil.sendYSMS).not.toHaveBeenCalled();
    expect(
      screen.getByRole("img", { name: "login.dyxz.refreshCaptcha" }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("login.dyxz.captcha"), {
      target: { value: "ABCD" },
    });
    await click("login.dyxz.send");
    expect(mocks.sdk.AuthUtil.sendYSMS).toHaveBeenCalledWith({
      mobile: "13800138000",
      verifyCode: "ABCD",
      captchaKey: "challenge",
    });
  });

  it("does not send SMS when challenge verification is unavailable", async () => {
    mocks.sdk.AuthUtil.getCaptchaRequired.mockResolvedValue({
      status: "err",
      msg: "Service unavailable",
    });
    await openSms();
    await click("login.dyxz.send");
    expect(mocks.sdk.AuthUtil.sendYSMS).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Service unavailable");
  });

  it("does not exchange rejected SMS credentials", async () => {
    mocks.sdk.AuthUtil.loginYSMS.mockResolvedValue({
      status: "err",
      msg: "Wrong code",
    });
    await openSms();
    fireEvent.change(screen.getByLabelText("login.dyxz.code"), {
      target: { value: "000000" },
    });
    await act(async () => {
      fireEvent.submit(
        screen.getByLabelText("login.dyxz.code").closest("form")!,
      );
    });
    expect(mocks.exchange).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Wrong code");
  });

  it("does not send or sign in without agreement", async () => {
    await openSms();
    fireEvent.click(screen.getByRole("checkbox"));
    await click("login.dyxz.send");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "login.dyxz.agreementRequired",
    );
    expect(mocks.sdk.AuthUtil.sendYSMS).not.toHaveBeenCalled();
  });

  it("ignores SMS login results after closing and permits reopening", async () => {
    let finish!: (value: unknown) => void;
    mocks.sdk.AuthUtil.loginYSMS.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await openSms();
    fireEvent.change(screen.getByLabelText("login.dyxz.code"), {
      target: { value: "123456" },
    });
    await act(async () => {
      fireEvent.submit(
        screen.getByLabelText("login.dyxz.code").closest("form")!,
      );
    });
    await click("login.dyxz.close");
    await act(async () => {
      finish({
        status: "ok",
        data: { Token: "late-token", UserInfo: { Eszid: "uid" } },
      });
    });
    expect(mocks.exchange).not.toHaveBeenCalled();
    await click("login.dyxz.sms");
    expect(
      screen.getByRole("button", { name: "login.dyxz.submit" }),
    ).toBeEnabled();
  });
});
