"use client";

import dynamic from "next/dynamic";

const GlobalBird = dynamic(() => import("./global-bird"), {
  ssr: false,
  loading: () => null,
});

export default function ClientGlobalBird() {
  return <GlobalBird />;
}
