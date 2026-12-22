"use client";

import { EmeraldApiError, formatAmount, type Report, shortId, type Status } from "@emerald/sdk";
import { type HTMLMotionProps, motion } from "motion/react";
import { useEffect, useState } from "react";
import { t } from "@/lib/messages";
import { TONE } from "@/lib/view";

export function Button({ look = "plain", className = "", ...props }: HTMLMotionProps<"button"> & { look?: "primary" | "plain" }) {
  return (
    <motion.button
      type="button"
      whileTap={props.disabled ? undefined : { scale: 0.97 }}
      transition={{ duration: 0.12 }}
      className={`btn btn-${look} ${className}`}
      {...props}
    />
  );
}

export function StatusText({ status }: { status: Status }) {
  return <span className="status" data-tone={TONE[status]}>{t.status[status]}</span>;
}

/** Shortened on screen, copied in full. */
export function CopyId({ name, value, href }: { name: string; value: string; href?: string | null }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  const text = <span className="mono" title={value}>{shortId(value)}</span>;
  return (
    <span className="id">
      {href ? <a href={href} target="_blank" rel="noreferrer">{text}</a> : text}
      <button
        type="button"
        className="copy"
        aria-label={copied ? t.evidence.copied : t.evidence.copyLabel(name)}
        onClick={() => void navigator.clipboard.writeText(value).then(() => setCopied(true), () => {})}
      >
        {copied ? t.evidence.copied : t.evidence.copy}
      </button>
    </span>
  );
}

export function useAmounts(report: Pick<Report, "decimals"> & { scenario?: unknown }) {
  const unit = report.scenario ? t.shares : t.units;
  const number = (raw: string, sign = false) => formatAmount(raw, report.decimals ?? 0, "en", { sign });
  return { number, withUnit: (raw: string) => `${number(raw)} ${unit}` };
}

export function errorText(error: unknown): string {
  if (!(error instanceof EmeraldApiError)) return t.errors.codes.UNAVAILABLE!;
  const { code, field, reason } = error.body;
  if (code === "INVALID_ADDRESS") {
    return field === "contractId" ? t.errors.contract : (t.errors.account[reason ?? ""] ?? t.errors.account.MALFORMED!);
  }
  if (code === "RATE_LIMITED") return t.errors.wait(error.retryAfter ?? 60);
  return t.errors.codes[code] ?? t.errors.generic;
}

export function ErrorNote({ error }: { error: unknown }) {
  return (
    <div className="notice diff" role="alert">
      <p>{errorText(error)}</p>
      {error instanceof EmeraldApiError && (
        <details className="small muted">
          <summary>{t.errors.details}</summary>
          <code>{error.body.code}</code>
        </details>
      )}
    </div>
  );
}
