"use client";

import { useEffect } from "react";
import { LoadFailed } from "@/components/loading";
import { SiteHeader } from "@/components/site-header";

/** 화면을 그리다 오류가 나도 빈 화면이 되지 않게 한다. */
export default function ErrorPage({ error }: { error: Error }) {
  useEffect(() => { console.error(error); }, [error]);
  return <><SiteHeader viewer={null} /><LoadFailed /></>;
}
