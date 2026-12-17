import CryptoJS from "crypto-js";
import JSEncrypt from "jsencrypt";
import { ApiError } from "@/services/http/errors";

function randomAesKey(length = 32): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  let key = "";
  for (let i = 0; i < length; i += 1) {
    key += chars.charAt(bytes[i] % chars.length);
  }
  return key;
}

export interface EncryptedPayload {
  bodyCipher: string;
  encryptKeyHeader: string;
}

/**
 * 登录请求加密：AES-256-ECB 加密请求体，RSA 公钥加密 AES 密钥。
 * 与外部业务网关的登录协议保持一致。
 */
export function encryptLoginPayload(
  payload: Record<string, unknown>,
  publicKey: string,
): EncryptedPayload {
  const plain = JSON.stringify(payload);
  const aesKey = randomAesKey(32);
  const bodyCipher = CryptoJS.AES.encrypt(
    CryptoJS.enc.Utf8.parse(plain),
    CryptoJS.enc.Utf8.parse(aesKey),
    { mode: CryptoJS.mode.ECB, padding: CryptoJS.pad.Pkcs7 },
  ).toString();
  const aesKeyBase64 = CryptoJS.enc.Utf8.parse(aesKey).toString(CryptoJS.enc.Base64);
  const rsa = new JSEncrypt();
  rsa.setPublicKey(publicKey);
  const encryptKeyHeader = rsa.encrypt(aesKeyBase64);
  if (!encryptKeyHeader) {
    throw new ApiError(0, "登录加密失败，请检查 RSA 公钥配置");
  }
  return { bodyCipher, encryptKeyHeader };
}
