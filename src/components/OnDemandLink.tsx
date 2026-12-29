"use client";

import Link, { useLinkStatus } from "next/link";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { useI18n } from "@/i18n/provider";

export type OnDemandLinkIndicator = "overlay" | "corner";

export interface OnDemandLinkProps extends Omit<ComponentProps<typeof Link>, "prefetch"> {
  readonly indicator?: OnDemandLinkIndicator;
  readonly children: ReactNode;
}

function PendingLinkStatus({ indicator }: { readonly indicator: OnDemandLinkIndicator }) {
  const { t } = useI18n();
  const [announced, setAnnounced] = useState(false);

  useEffect(() => {
    setAnnounced(true);
  }, []);

  return (
    <span
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-link-pending="true"
      className={
        indicator === "overlay"
          ? "pointer-events-none absolute inset-0 flex items-center justify-center"
          : "pointer-events-none absolute right-4 top-3.5 inline-flex shrink-0 items-center"
      }
    >
      <span
        aria-hidden="true"
        className="inline-block h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin motion-reduce:border-t-current motion-reduce:border-dotted"
      />
      <span className="sr-only">{announced ? ` ${t("navigation.loadingPage")}` : ""}</span>
    </span>
  );
}

function OnDemandLinkContent({
  indicator,
  children,
}: {
  readonly indicator: OnDemandLinkIndicator;
  readonly children: ReactNode;
}) {
  const { pending } = useLinkStatus();

  return (
    <>
      {indicator === "overlay" ? (
        <span className={pending ? "opacity-0" : undefined}>{children}</span>
      ) : (
        children
      )}
      {pending ? <PendingLinkStatus indicator={indicator} /> : null}
    </>
  );
}

export function OnDemandLink({
  indicator = "overlay",
  className,
  children,
  ...rest
}: OnDemandLinkProps) {
  return (
    <Link prefetch={false} {...rest} className={className ? `relative ${className}` : "relative"}>
      <OnDemandLinkContent indicator={indicator}>{children}</OnDemandLinkContent>
    </Link>
  );
}
