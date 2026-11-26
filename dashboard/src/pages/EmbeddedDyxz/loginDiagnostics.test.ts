import { describe, expect, it } from "vitest";
import {
  nativeCredentialFields,
  safeLoginFailure,
} from "./loginDiagnosticData";

describe("temporary native login diagnostics", () => {
  it("keeps only known backend categories and HTTP status", () => {
    const error = new Error(
      JSON.stringify({
        error: {
          code: "DYXZ_INVALID_CREDENTIALS",
          message: "secret raw message",
          details: {
            diagnostic_reason: "mobile_invalid",
            diagnostic_stage: "mobile_decode",
            upstream_status: 200,
            token: "secret-token",
            mobile: "13800138000",
          },
        },
      }),
    );
    expect(safeLoginFailure(error)).toEqual({
      code: "DYXZ_INVALID_CREDENTIALS",
      reason: "mobile_invalid",
      stage: "mobile_decode",
      upstream_status: 200,
    });
  });
  it("drops unknown values even if placed in diagnostic fields", () => {
    expect(
      safeLoginFailure(
        new Error(
          JSON.stringify({
            error: {
              code: "secret-token",
              details: {
                diagnostic_reason: "13800138000",
                diagnostic_stage: "secret-token",
                upstream_status: 123456,
              },
            },
          }),
        ),
      ),
    ).toEqual({ code: "other_error" });
  });
  it("reports field presence and types without retaining values", () => {
    const fields = nativeCredentialFields(
      JSON.stringify({
        Token: "secret-token",
        UserInfo: {
          MemberUid: "secret-id",
          Eszid: 123,
          MemberToken: "secret-member-token",
          Mobile: "13800138000",
        },
      }),
    );
    expect(fields).toMatchObject({
      Token_present: true,
      Token_type: "string",
      MemberUid_type: "string",
      Eszid_type: "number",
      MemberToken_type: "string",
    });
    const text = JSON.stringify(fields);
    expect(text).not.toContain("secret");
    expect(text).not.toContain("13800138000");
  });
  it("distinguishes empty SDK member fields without printing their values", () => {
    expect(
      nativeCredentialFields({
        Token: "valid",
        UserInfo: { MemberUid: "", Eszid: "   ", MemberToken: null },
      }),
    ).toMatchObject({
      Token_nonempty: true,
      token_nonempty: false,
      MemberUid_present: true,
      MemberUid_type: "string",
      MemberUid_nonempty: false,
      Eszid_nonempty: false,
      MemberToken_nonempty: false,
    });
  });
});
