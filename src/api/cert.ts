// PEM <-> DER helpers and certificate summaries (node:crypto X509Certificate).
import { X509Certificate } from "node:crypto";

/** Accepts PEM text or raw DER bytes; returns DER as base64 (the API's _bin format). */
export function toDerBase64(input: Uint8Array | string): string {
  const text = typeof input === "string" ? input : new TextDecoder().decode(input);
  const m = text.match(/-----BEGIN [^-]+-----([\s\S]*?)-----END [^-]+-----/);
  if (m) return m[1]!.replace(/\s+/g, "");
  if (typeof input === "string") throw new Error("Not a PEM block");
  return Buffer.from(input).toString("base64");
}

export function derToPem(derB64: string, label = "CERTIFICATE"): string {
  const lines = derB64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

export interface CertSummary {
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  serial: string;
  fingerprint256: string;
}

export function certSummary(derB64: string): CertSummary | null {
  try {
    const c = new X509Certificate(Buffer.from(derB64, "base64"));
    return {
      subject: c.subject.replace(/\n/g, ", "),
      issuer: c.issuer.replace(/\n/g, ", "),
      validFrom: c.validFrom,
      validTo: c.validTo,
      serial: c.serialNumber,
      fingerprint256: c.fingerprint256,
    };
  } catch {
    return null;
  }
}

/** Hex serial ("01:AB" or "01ab") to base64 bytes, for Serial_bin. Empty -> "". */
export function serialHexToB64(hex: string): string {
  const h = hex.replace(/[^0-9a-fA-F]/g, "");
  if (!h) return "";
  return Buffer.from(h.length % 2 ? "0" + h : h, "hex").toString("base64");
}

export function b64ToHex(b64: string | undefined): string {
  if (!b64) return "";
  return Buffer.from(b64, "base64").toString("hex").toUpperCase().replace(/(..)(?=.)/g, "$1:");
}
