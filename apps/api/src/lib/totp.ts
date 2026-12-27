import * as OTPAuth from "otpauth";

export function newTotpSecret(): string {
  return new OTPAuth.Secret({ size: 20 }).base32;
}

function make(secretBase32: string, label = "owner") {
  return new OTPAuth.TOTP({
    issuer: "ToolRental",
    label,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

export const totpUri = (secret: string, label: string) => make(secret, label).toString();
export const totpNow = (secret: string) => make(secret).generate();
/** Accepts the current code and one step either side. */
export function verifyTotp(secret: string, code: string): boolean {
  return make(secret).validate({ token: code, window: 1 }) !== null;
}
