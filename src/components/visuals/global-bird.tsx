"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import InteractiveBird, { type AnimationMap, type BirdMessage } from "./InteractiveBird";
import { useI18n } from "@/lib/i18n";

// Sprite sheet /bird.png (576×384, sel 64px, grid 9×6) menyimpan TIGA animasi
// per baris (masing-masing 3 frame), bukan satu animasi 9 frame — karena itu
// setiap sequence di sini memakai offset `col` dan 1–3 frame saja.
const owlAnimationMap: AnimationMap = {
  FLY_FLAP:   { row: 0, col: 0, frames: 3, fps: 12 },
  FLY_GLIDE:  { row: 2, col: 4, frames: 2, fps: 3 },
  FLEE_FLAP:  { row: 0, col: 0, frames: 3, fps: 20 },
  TAKEOFF:    { row: 2, col: 6, frames: 3, fps: 14, loop: false },
  LAND:       { row: 1, col: 3, frames: 3, fps: 12, loop: false },
  PERCH_IDLE:   { row: 2, col: 0, frames: 3, fps: 4 },
  PERCH_LOOK_L: { row: 3, col: 6, frames: 3, fps: 5, loop: false },
  PERCH_LOOK_R: { row: 4, col: 3, frames: 1, fps: 2, loop: false },
  PERCH_PREEN:  { row: 4, col: 0, frames: 3, fps: 6, loop: false },
  PERCH_PECK:   { row: 5, col: 6, frames: 3, fps: 5, loop: false },
  SEARCH_GLIDE: { row: 0, col: 3, frames: 3, fps: 12 },
};

const perchSelectors = ["h1", "h2", ".perch-spot"];

// Rute yang tidak perlu burung (CMS studio, halaman demo dengan burungnya sendiri)
const EXCLUDED_PREFIXES = ["/studio", "/demo-burung"];

export default function GlobalBird() {
  const pathname = usePathname();
  const { t } = useI18n() as { t: (k: string, f?: string) => string };
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const messages = useMemo<BirdMessage[]>(() => [
    {
      text: t("bird.msg.hello", "Halo! Selamat datang di TUNAS ESTA INDONESIA 👋"),
    },
    {
      text: t("bird.msg.walet", "Tahukah kamu? Sarang burung walet dibuat dari air liur burung walet dan kaya akan nutrisi."),
      href: "/tentang/apa-itu-sarang-burung-walet",
      cta: t("bird.msg.cta.more", "Selengkapnya →"),
    },
    {
      text: t("bird.msg.cert", "Produk kami tersertifikasi dan telah diekspor ke berbagai negara."),
      href: "/sertifikasi",
      cta: t("bird.msg.cta.cert", "Lihat sertifikasi →"),
    },
    {
      text: t("bird.msg.career", "Kami selalu mencari talenta terbaik. Yuk lihat lowongan yang tersedia!"),
      href: "/karier",
      cta: t("bird.msg.cta.career", "Lihat karier →"),
    },
    {
      text: t("bird.msg.product", "Penasaran dengan produk sarang walet kami?"),
      href: "/produk",
      cta: t("bird.msg.cta.product", "Lihat produk →"),
    },
    {
      text: t("bird.msg.contact", "Ada pertanyaan? Tim kami siap membantu."),
      href: "/kontak",
      cta: t("bird.msg.cta.contact", "Hubungi kami →"),
    },
  ], [t]);

  if (reducedMotion) return null;
  if (EXCLUDED_PREFIXES.some((p) => pathname?.startsWith(p))) return null;

  return (
    <InteractiveBird
      spriteSheetSrc="/bird.png"
      birdSize={85}
      flySpeed={180}
      mouseRepelDistance={150}
      fleeSpeedThreshold={450}
      spriteCols={9}
      spriteRows={6}
      animationMap={owlAnimationMap}
      perchSelectors={perchSelectors}
      messages={messages}
      bubbleDurationMs={6000}
    />
  );
}
