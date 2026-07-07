"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";

/** ---- Types (export supaya bisa dipakai di page jika perlu) ---- */
export type SequenceKey =
  | "FLY_FLAP"
  | "FLY_GLIDE"
  | "FLEE_FLAP"
  | "LAND"
  | "TAKEOFF"
  | "PERCH_IDLE"
  | "PERCH_LOOK_L"
  | "PERCH_LOOK_R"
  | "PERCH_PREEN"
  | "PERCH_PECK"
  | "SEARCH_GLIDE";

export type AnimationSequence = {
  row: number;      // baris di sprite sheet (0-based)
  col?: number;     // kolom awal di sprite sheet (0-based, default 0) —
                    // penting untuk sheet yang menyimpan >1 animasi per baris
  frames: number;   // jumlah frame mulai dari `col`
  fps: number;      // frame per detik
  loop?: boolean;   // default true
};

export type AnimationMap = Partial<Record<SequenceKey, AnimationSequence>> & {
  // minimal wajib ada
  FLY_FLAP: AnimationSequence;
  PERCH_IDLE: AnimationSequence;
  FLEE_FLAP: AnimationSequence;
};

export type BirdMessage = {
  text: string;
  href?: string; // link opsional yang ditampilkan di bubble
  cta?: string;  // label link (default "Selengkapnya →")
};

type BirdStatus = "FLYING" | "SEARCHING" | "APPROACHING" | "PERCHED" | "FLEEING";

type Props = {
  spriteSheetSrc: string;
  spriteCols: number;
  spriteRows: number;
  animationMap: AnimationMap;
  birdSize?: number;
  flySpeed?: number;
  mouseRepelDistance?: number;
  /** Burung hanya kabur jika kursor bergerak lebih cepat dari ini (px/detik).
   *  Mendekat pelan-pelan tidak menakutinya — supaya bisa diklik. */
  fleeSpeedThreshold?: number;
  perchSelectors?: string[];
  /** Pesan yang muncul bergiliran saat burung diklik */
  messages?: BirdMessage[];
  /** Lama bubble tampil sebelum hilang sendiri (ms) */
  bubbleDurationMs?: number;
};

type BirdState = {
  pos: { x: number; y: number };
  vel: { x: number; y: number };
  angle: number;
  dir: number; // 1 = kiri, -1 = kanan
  state: BirdStatus;

  seqKey: SequenceKey;
  seqTimer: number;
  seqFrame: number;
  seqOneShotNext?: SequenceKey;

  nextIdleAt: number;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const angleLerp = (a: number, b: number, t: number) => {
  let d = b - a;
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

export default function InteractiveBird({
  spriteSheetSrc,
  spriteCols,
  spriteRows,
  animationMap,
  birdSize = 85,
  flySpeed = 180,
  mouseRepelDistance = 120,
  fleeSpeedThreshold = 450,
  perchSelectors = ["h1", "h2", ".perch-spot"],
  messages = [],
  bubbleDurationMs = 6000,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const birdRef = useRef<BirdState | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const frameSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const lastTimeRef = useRef<number>(0);
  const rafRef = useRef<number>(0);

  const perchElsRef = useRef<Element[]>([]);
  const targetElRef = useRef<Element | null>(null);
  const mouseRef = useRef<{ x: number; y: number; speed: number; lastAt: number }>({
    x: -9999, y: -9999, speed: 0, lastAt: 0,
  });
  const timersRef = useRef<{ stateChange: number; flee: number; calmUntil: number }>({
    stateChange: 0, flee: 0, calmUntil: 0,
  });
  const cursorActiveRef = useRef(false);

  // --- Speech bubble state ---
  const [bubbleMsg, setBubbleMsg] = useState<BirdMessage | null>(null);
  const [bubbleVisible, setBubbleVisible] = useState(false);
  const msgIndexRef = useRef(0);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesRef = useRef<BirdMessage[]>(messages);
  messagesRef.current = messages; // selalu segar tanpa jadi dependency effect

  /** Titik hinggap dari sebuah elemen (dihitung ulang tiap frame agar ikut scroll) */
  const perchPoint = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top - 10 };
  };

  const isPerchVisible = useCallback((el: Element) => {
    if (!el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return (
      r.width > birdSize &&
      r.top - 10 > 80 && // di bawah header, bukan di luar layar atas
      r.top < window.innerHeight - 40 &&
      r.left >= 0 &&
      r.right <= window.innerWidth
    );
  }, [birdSize]);

  const scanPerch = useCallback(() => {
    const sel = perchSelectors.join(", ");
    if (!sel) return;
    const list: Element[] = [];
    document.querySelectorAll(sel).forEach((el) => {
      if (isPerchVisible(el)) list.push(el);
    });
    perchElsRef.current = list;
  }, [perchSelectors, isPerchVisible]);

  const play = (key: SequenceKey, oneShotNext?: SequenceKey) => {
    const bird = birdRef.current!;
    bird.seqKey = key;
    bird.seqTimer = 0;
    bird.seqFrame = 0;
    bird.seqOneShotNext = oneShotNext;
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let cancelled = false;

    const resizeCanvas = () => {
      const pr = Math.max(1, window.devicePixelRatio || 1);
      canvas.width = window.innerWidth * pr;
      canvas.height = window.innerHeight * pr;
      ctx.setTransform(pr, 0, 0, pr, 0, 0);
    };

    const initBird = () => {
      birdRef.current = {
        pos: { x: window.innerWidth * 0.8, y: window.innerHeight * 0.25 },
        vel: { x: -flySpeed, y: (Math.random() - 0.5) * flySpeed * 0.5 },
        angle: 0,
        dir: 1,
        state: "FLYING",
        seqKey: "FLY_FLAP",
        seqTimer: 0,
        seqFrame: 0,
        nextIdleAt: 0,
      };
      timersRef.current.stateChange = Date.now() + 4000;
    };

    const tick = (tNow: number) => {
      if (cancelled || !birdRef.current) return;
      const dt = Math.min(0.032, (tNow - lastTimeRef.current) / 1000);
      lastTimeRef.current = tNow;

      const now = Date.now();
      const bird = birdRef.current;
      const m = mouseRef.current;

      // --- State Machine ---
      // Kabur hanya jika kursor DEKAT dan BERGERAK CEPAT (gerakan pelan tidak menakuti,
      // supaya burung bisa didekati lalu diklik). calmUntil aktif setelah diklik.
      const md = Math.hypot(bird.pos.x - m.x, bird.pos.y - m.y);
      const mouseSpeed = now - m.lastAt < 120 ? m.speed : 0;
      if (
        md < mouseRepelDistance &&
        mouseSpeed > fleeSpeedThreshold &&
        now > timersRef.current.calmUntil &&
        bird.state !== "FLEEING"
      ) {
        bird.state = "FLEEING";
        play("FLEE_FLAP");
        timersRef.current.flee = now + 2000;
        targetElRef.current = null;
      }

      switch (bird.state) {
        case "FLYING": {
          if (now > timersRef.current.stateChange) bird.state = "SEARCHING";
          bird.vel.x += (Math.random() - 0.5) * 80 * dt;
          bird.vel.y += (Math.random() - 0.5) * 60 * dt;
          if (animationMap.FLY_GLIDE) {
            if (bird.seqKey === "FLY_FLAP" && Math.random() < 0.005) play("FLY_GLIDE");
            else if (bird.seqKey === "FLY_GLIDE" && Math.random() < 0.02) play("FLY_FLAP");
          }
          break;
        }
        case "SEARCHING": {
          bird.vel.x += (Math.random() - 0.5) * 50 * dt;
          bird.vel.y += (Math.random() - 0.5) * 40 * dt;
          // cari perch terdekat (tanpa sort)
          let best: Element | null = null;
          let bestD = Infinity;
          for (const el of perchElsRef.current) {
            const p = perchPoint(el);
            const d = (p.x - bird.pos.x) ** 2 + (p.y - bird.pos.y) ** 2;
            if (d < bestD) { bestD = d; best = el; }
          }
          if (best) {
            targetElRef.current = best;
            bird.state = "APPROACHING";
            if (bird.seqKey !== "FLY_FLAP") play("FLY_FLAP");
          } else {
            bird.state = "FLYING";
            timersRef.current.stateChange = now + 5000;
          }
          break;
        }
        case "APPROACHING": {
          const el = targetElRef.current;
          if (!el || !isPerchVisible(el)) {
            targetElRef.current = null;
            bird.state = "SEARCHING";
            break;
          }
          const tp = perchPoint(el);
          const dx = tp.x - bird.pos.x;
          const dy = tp.y - bird.pos.y;
          const dist = Math.hypot(dx, dy);

          if (dist < 40 && animationMap.LAND) {
            play("LAND", "PERCH_IDLE");
            bird.state = "PERCHED";
            bird.vel.x = 0; bird.vel.y = 0;
            bird.nextIdleAt = now + 800;
          } else if (dist < 15) {
            bird.state = "PERCHED";
            bird.vel.x = 0; bird.vel.y = 0;
            play("PERCH_IDLE");
            bird.nextIdleAt = now + 800;
          } else {
            const mag = Math.max(1, dist);
            const spd = Math.min(flySpeed * 1.2, Math.max(flySpeed * 0.3, dist * 1.5));
            const f = dist < 50 ? 0.15 : 0.08;
            bird.vel.x = lerp(bird.vel.x, (dx / mag) * spd, f);
            bird.vel.y = lerp(bird.vel.y, (dy / mag) * spd, f);
            if (bird.seqKey !== "FLY_FLAP") play("FLY_FLAP");
          }
          break;
        }
        case "PERCHED": {
          const el = targetElRef.current;
          // ikut elemen saat halaman di-scroll; kalau perch hilang dari layar → terbang lagi
          if (!el || !isPerchVisible(el)) {
            targetElRef.current = null;
            bird.state = "FLYING";
            if (animationMap.TAKEOFF) play("TAKEOFF", "FLY_FLAP"); else play("FLY_FLAP");
            bird.vel = { x: (Math.random() > 0.5 ? 1 : -1) * flySpeed * 0.7, y: -flySpeed * 0.8 };
            timersRef.current.stateChange = now + 4000;
            break;
          }
          const tp = perchPoint(el);
          bird.pos.x = lerp(bird.pos.x, tp.x, 0.25);
          bird.pos.y = lerp(bird.pos.y, tp.y, 0.25);
          bird.vel.x = 0; bird.vel.y = 0;

          if (now > bird.nextIdleAt) {
            const picks = [
              "PERCH_IDLE",
              animationMap.PERCH_LOOK_L && "PERCH_LOOK_L",
              animationMap.PERCH_LOOK_R && "PERCH_LOOK_R",
              animationMap.PERCH_PREEN && "PERCH_PREEN",
              animationMap.PERCH_PECK && "PERCH_PECK",
            ].filter(Boolean) as SequenceKey[];
            const next = picks[Math.floor(Math.random() * picks.length)] || "PERCH_IDLE";
            const oneShot = next !== "PERCH_IDLE";
            play(next, oneShot ? "PERCH_IDLE" : undefined);
            bird.nextIdleAt = now + (oneShot ? 1200 : 2000 + Math.random() * 2000);
          }

          if (Math.random() < 0.0015) {
            if (animationMap.TAKEOFF) play("TAKEOFF", "FLY_FLAP"); else play("FLY_FLAP");
            bird.state = "FLYING";
            targetElRef.current = null;
            const d = Math.random() > 0.5 ? 1 : -1;
            bird.vel = { x: d * flySpeed * 0.7, y: -flySpeed * 0.8 };
            timersRef.current.stateChange = now + (4000 + Math.random() * 4000);
          }
          break;
        }
        case "FLEEING": {
          const ang = Math.atan2(bird.pos.y - m.y, bird.pos.x - m.x);
          bird.vel.x = lerp(bird.vel.x, Math.cos(ang) * flySpeed * 2.5, 0.15);
          bird.vel.y = lerp(bird.vel.y, Math.sin(ang) * flySpeed * 2.5, 0.15);
          if (bird.seqKey !== "FLEE_FLAP") play("FLEE_FLAP");
          if (now > timersRef.current.flee) {
            bird.state = "FLYING";
            timersRef.current.stateChange = now + 5000;
            play("FLY_FLAP");
          }
          break;
        }
      }

      // limit kecepatan
      const sp = Math.hypot(bird.vel.x, bird.vel.y);
      const maxSp = bird.state === "FLEEING" ? flySpeed * 2.5 : flySpeed * 1.2;
      if (sp > maxSp) {
        bird.vel.x = (bird.vel.x / sp) * maxSp;
        bird.vel.y = (bird.vel.y / sp) * maxSp;
      }

      // posisi + pantulan
      bird.pos.x += bird.vel.x * dt;
      bird.pos.y += bird.vel.y * dt;
      if (bird.pos.x < birdSize) bird.vel.x = Math.abs(bird.vel.x);
      if (bird.pos.x > window.innerWidth - birdSize) bird.vel.x = -Math.abs(bird.vel.x);
      if (bird.pos.y < birdSize) bird.vel.y = Math.abs(bird.vel.y);
      if (bird.pos.y > window.innerHeight - birdSize) bird.vel.y = -Math.abs(bird.vel.y);

      // orientasi & angle
      if (bird.state !== "PERCHED") {
        const targetDir = bird.vel.x > 0 ? -1 : 1; // kanan = -1 (sprite default kiri)
        bird.dir = lerp(bird.dir, targetDir, 0.25);
      }
      const flip = bird.dir >= 0 ? 1 : -1;
      const targetAngle = bird.state !== "PERCHED" ? (bird.vel.y / flySpeed) * 0.4 * flip : 0;
      bird.angle = angleLerp(bird.angle, targetAngle, 0.1);

      // advance sequence
      const seq = animationMap[bird.seqKey]!;
      const loop = seq.loop ?? true;
      bird.seqTimer += dt;
      if (bird.seqTimer >= 1 / seq.fps) {
        bird.seqTimer = 0;
        bird.seqFrame++;
        if (bird.seqFrame >= seq.frames) {
          if (loop) {
            bird.seqFrame = 0;
          } else {
            bird.seqFrame = seq.frames - 1;
            if (bird.seqOneShotNext) play(bird.seqOneShotNext);
          }
        }
      }

      // kursor jadi pointer saat dekat burung (canvas pointer-events: none,
      // jadi affordance klik diberikan lewat body cursor)
      const clickable = md < Math.max(50, birdSize * 0.8);
      if (clickable !== cursorActiveRef.current) {
        cursorActiveRef.current = clickable;
        document.body.style.cursor = clickable ? "pointer" : "";
      }

      // render
      const img = imgRef.current;
      if (img) {
        const f = frameSizeRef.current;
        const w = birdSize;
        const h = birdSize * (f.h / f.w);
        const col = (seq.col ?? 0) + Math.min(seq.frames - 1, bird.seqFrame);
        const row = seq.row;

        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.save();
        ctx.translate(bird.pos.x, bird.pos.y);
        ctx.scale(flip, 1);
        ctx.rotate(bird.angle);
        ctx.drawImage(
          img,
          col * f.w, row * f.h,
          f.w, f.h,
          -w / 2, -h / 2,
          w, h
        );
        ctx.restore();
      }

      // bubble mengikuti burung
      const bubble = bubbleRef.current;
      if (bubble) {
        const half = 130; // ~setengah lebar maksimum bubble + margin
        const bx = Math.min(Math.max(bird.pos.x, half), window.innerWidth - half);
        const by = Math.max(bird.pos.y - birdSize * 0.55, 90);
        bubble.style.transform = `translate(${bx}px, ${by}px) translate(-50%, -100%)`;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    // load sprite
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      frameSizeRef.current = {
        w: img.naturalWidth / spriteCols,
        h: img.naturalHeight / spriteRows,
      };
      resizeCanvas();
      initBird();
      scanPerch();
      lastTimeRef.current = performance.now();
      rafRef.current = requestAnimationFrame(tick);
    };
    img.src = spriteSheetSrc;

    const onMove = (e: MouseEvent) => {
      const m = mouseRef.current;
      const t = performance.now();
      const dtm = Math.max(1, t - m.lastAt);
      const dist = Math.hypot(e.clientX - m.x, e.clientY - m.y);
      // kecepatan kursor (px/detik), dihaluskan agar tidak spike
      m.speed = m.speed * 0.6 + (dist / dtm) * 1000 * 0.4;
      m.x = e.clientX;
      m.y = e.clientY;
      m.lastAt = t;
    };

    const onClick = (e: MouseEvent) => {
      const bird = birdRef.current;
      if (!bird) return;
      const d = Math.hypot(bird.pos.x - e.clientX, bird.pos.y - e.clientY);
      const clickRadius = Math.max(50, birdSize * 0.8);

      if (d < clickRadius) {
        const msgs = messagesRef.current;
        if (msgs.length === 0) return;
        const msg = msgs[msgIndexRef.current % msgs.length];
        msgIndexRef.current++;
        setBubbleMsg(msg);
        setBubbleVisible(true);
        if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        hideTimerRef.current = setTimeout(() => setBubbleVisible(false), bubbleDurationMs);

        // burung tenang sebentar (tidak kabur) supaya bubble bisa dibaca,
        // dan beri reaksi kecil kalau sedang hinggap
        timersRef.current.calmUntil = Date.now() + bubbleDurationMs;
        if (bird.state === "PERCHED") {
          if (animationMap.PERCH_PREEN) play("PERCH_PREEN", "PERCH_IDLE");
          bird.nextIdleAt = Date.now() + 2500;
        }
      } else if (d > clickRadius * 2) {
        // klik jauh dari burung menutup bubble
        setBubbleVisible(false);
      }
    };

    const onResize = () => { resizeCanvas(); scanPerch(); };
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (scrollTimer) return;
      scrollTimer = setTimeout(() => { scrollTimer = null; scanPerch(); }, 300);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("click", onClick);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, { passive: true });
    const interval = setInterval(scanPerch, 2000);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("click", onClick);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      clearInterval(interval);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (scrollTimer) clearTimeout(scrollTimer);
      if (cursorActiveRef.current) document.body.style.cursor = "";
    };
  }, [spriteSheetSrc, spriteCols, spriteRows, animationMap, birdSize, flySpeed, mouseRepelDistance, fleeSpeedThreshold, perchSelectors, scanPerch, isPerchVisible, bubbleDurationMs]);

  return (
    <>
      <canvas
        ref={canvasRef}
        aria-hidden
        style={{
          position: "fixed",
          inset: 0,
          width: "100vw",
          height: "100vh",
          pointerEvents: "none",
          zIndex: 9999,
        }}
      />
      <div
        ref={bubbleRef}
        role="status"
        style={{
          position: "fixed",
          left: 0,
          top: 0,
          zIndex: 10000,
          transform: "translate(-9999px, -9999px)",
          pointerEvents: bubbleVisible ? "auto" : "none",
          opacity: bubbleVisible ? 1 : 0,
          transition: "opacity 0.25s ease",
        }}
      >
        {bubbleMsg && (
          <div
            style={{
              position: "relative",
              maxWidth: 240,
              padding: "10px 14px",
              background: "#ffffff",
              border: "1px solid #e4e4e7",
              borderRadius: 14,
              boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
              fontSize: 13,
              lineHeight: 1.45,
              color: "#27272a",
              marginBottom: 8,
            }}
          >
            {bubbleMsg.text}
            {bubbleMsg.href && (
              <div style={{ marginTop: 6 }}>
                <Link
                  href={bubbleMsg.href}
                  onClick={() => setBubbleVisible(false)}
                  style={{ color: "#047857", fontWeight: 600, textDecoration: "none" }}
                >
                  {bubbleMsg.cta ?? "Selengkapnya →"}
                </Link>
              </div>
            )}
            {/* ekor bubble */}
            <div
              style={{
                position: "absolute",
                left: "50%",
                bottom: -6,
                width: 12,
                height: 12,
                background: "#ffffff",
                borderRight: "1px solid #e4e4e7",
                borderBottom: "1px solid #e4e4e7",
                transform: "translateX(-50%) rotate(45deg)",
              }}
            />
          </div>
        )}
      </div>
    </>
  );
}
