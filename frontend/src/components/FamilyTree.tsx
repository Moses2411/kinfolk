import { useEffect, useMemo, useRef, useState } from "react";
import { isElderly, personEmoji } from "../lib/format";
import type { TreeNode, TreePayload } from "../lib/types";

const R1 = 230;
const R2 = 380;
// Slow continuous orbit while idle (radians per frame) — a gentle planetary spin.
const ROTATE_SPEED = 0.0016;

const AVATAR_COLORS = [
  { bg: "#f4e1d4", fg: "#7c3a20" },
  { bg: "#e4ece5", fg: "#2c4639" },
  { bg: "#f5ead2", fg: "#7a5a1e" },
  { bg: "#e7edf2", fg: "#2e4b63" },
  { bg: "#f3e4e9", fg: "#6e2f49" },
  { bg: "#ece6f2", fg: "#4b3670" },
];

function avatarColor(name: string) {
  let h = 0;
  for (const c of name || "") h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function drawPersonEmoji(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  gender: string | null,
  elderly: boolean
) {
  ctx.save();
  ctx.font = `${Math.round(r * 1.55)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(personEmoji(gender, elderly), cx, cy + r * 0.06);
  ctx.restore();
}

function parseStoryTime(value: string): number {
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value);
  const ms = new Date(hasZone ? value : `${value}Z`).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/** Glow ring that pulses while a 24-hour story is live and fades as it expires. */
function drawStoryRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  opacity = 1,
  pulse = 0
) {
  const alpha = Math.max(0, Math.min(1, opacity));
  if (alpha <= 0) return;
  let grad: CanvasGradient;
  try {
    grad = ctx.createConicGradient(0, x, y);
    grad.addColorStop(0, "#177a55");
    grad.addColorStop(0.25, "#34d399");
    grad.addColorStop(0.5, "#a7f3d0");
    grad.addColorStop(0.75, "#22c55e");
    grad.addColorStop(1, "#177a55");
  } catch {
    grad = ctx.createLinearGradient(x - radius, y - radius, x + radius, y + radius);
    grad.addColorStop(0, "#177a55");
    grad.addColorStop(1, "#34d399");
  }
  ctx.save();
  ctx.globalAlpha = alpha;

  // Soft green member glow — only for an active story.
  const glowRadius = radius + 18 + pulse * 10;
  const glow = ctx.createRadialGradient(x, y, radius - 2, x, y, glowRadius);
  glow.addColorStop(0, `rgba(52, 211, 153, ${(0.30 + pulse * 0.2).toFixed(3)})`);
  glow.addColorStop(0.5, `rgba(23, 122, 85, ${(0.16 + pulse * 0.14).toFixed(3)})`);
  glow.addColorStop(1, "rgba(23, 122, 85, 0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, glowRadius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = grad;
  ctx.lineWidth = 3.4 + pulse * 1.3;
  ctx.shadowBlur = 10 + pulse * 10;
  ctx.shadowColor = "#177a55";
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Deterministic twinkling starfield (stable across frames/re-renders).
const STARS = (() => {
  const rnd = (n: number) => {
    const x = Math.sin(n) * 43758.5453;
    return x - Math.floor(x);
  };
  const out: { x: number; y: number; r: number; spd: number; ph: number }[] = [];
  for (let i = 0; i < 120; i++) {
    out.push({
      x: rnd(i * 12.9898 + 78.233),
      y: rnd(i * 39.425 + 11.371),
      r: 0.4 + rnd(i * 7.17 + 3.1) * 1.3,
      spd: 0.4 + rnd(i * 19.19 + 5.7) * 1.8,
      ph: rnd(i * 23.45 + 9.3) * Math.PI * 2,
    });
  }
  return out;
})();

interface Placement {
  node: TreeNode;
  r: number;
  angle: number;
  rootDx: number;
}

interface FamilyTreeProps {
  tree: TreePayload;
  viewerNodeId: number | null;
  selectedId: number | null;
  onSelect: (nodeId: number) => void;
}

export function FamilyTree({ tree, viewerNodeId, selectedId, onSelect }: FamilyTreeProps) {
  const [mode, setMode] = useState<"constellation" | "list">("constellation");
  const [query, setQuery] = useState("");
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Glow is driven solely by active 24-hour stories, never permanent posts.
  const storyExpiries = useMemo(
    () => new Map(tree.story_nodes.map((story) => [story.node_id, parseStoryTime(story.expires_at)])),
    [tree]
  );
  const [, setExpiryTick] = useState(0);
  const byId = useMemo(() => new Map(tree.nodes.map((n) => [n.id, n])), [tree]);
  const imageCacheRef = useRef<Map<number, HTMLImageElement>>(new Map());

  // Node layout: roots at the heart, branches orbiting, descendants outward.
  const placements = useMemo<Placement[]>(() => {
    const out: Placement[] = [];
    const branches = tree.branches;
    const count = branches.length || 1;
    const start = -Math.PI / 2;
    const step = (Math.PI * 2) / count;

    tree.roots.forEach((root, i) => {
      out.push({ node: root, r: 0, angle: 0, rootDx: i === 0 ? -64 : 64 });
    });

    branches.forEach((branch, i) => {
      const angle = start + i * step;
      out.push({ node: branch.node, r: R1, angle, rootDx: 0 });
      const kids = branch.children;
      // Fan children out with enough angular separation so their medallions
      // never collide, even as the constellation spins.
      const spread = kids.length > 1 ? Math.min(0.85, (kids.length - 1) * 0.28) : 0;
      kids.forEach((child, j) => {
        const a = angle + (j - (kids.length - 1) / 2) * spread;
        out.push({ node: child, r: R2, angle: a, rootDx: 0 });
      });
    });
    return out;
  }, [tree]);

  // Keep mutable animation state in refs (no re-render per frame).
  const stateRef = useRef({ yaw: 0, targetYaw: 0, pitch: 0.95, targetPitch: 0.95, zoom: 1, targetZoom: 1, hoverId: null as number | null });
  const propsRef = useRef({ tree, viewerNodeId, selectedId, storyExpiries, byId, placements });
  useEffect(() => {
    propsRef.current = { tree, viewerNodeId, selectedId, storyExpiries, byId, placements };
  }, [tree, viewerNodeId, selectedId, storyExpiries, byId, placements]);

  // Re-render list view periodically so expired story rings disappear.
  useEffect(() => {
    if (mode !== "list" || tree.story_nodes.length === 0) return;
    const timer = window.setInterval(() => setExpiryTick((tick) => tick + 1), 30000);
    return () => window.clearInterval(timer);
  }, [mode, tree.story_nodes.length]);

  // Preload member profile pictures so the constellation can draw them.
  useEffect(() => {
    const cache = imageCacheRef.current;
    for (const node of tree.nodes) {
      if (node.photo_thumb_url && !cache.has(node.id)) {
        const img = new Image();
        img.src = node.photo_thumb_url;
        cache.set(node.id, img);
      }
    }
  }, [tree.nodes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || mode !== "constellation") return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    function computeFitZoom() {
      const margin = 24;
      const pitch = Math.max(0.45, stateRef.current.pitch);
      const horiz = (width / 2 - margin) / R2;
      const vert = (height / 2 - margin) / (R2 * pitch);
      // Fit the whole orbit (including medallions and story rings) inside the
      // canvas, so every node stays visible while it spins — nothing clips.
      return Math.max(0.3, Math.min(1.45, Math.min(horiz, vert)));
    }

    function resize() {
      const rect = canvas!.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      // Map drawing coordinates back to CSS pixels so the constellation stays
      // centred and fills the canvas on high-DPI (retina) screens.
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (width > 0 && height > 0) {
        const fit = computeFitZoom();
        stateRef.current.zoom = fit;
        stateRef.current.targetZoom = fit;
      }
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    function project(p: Placement, st: typeof stateRef.current, cx: number, cy: number) {
      const angle = p.angle + st.yaw;
      const r = p.r * st.zoom;
      const sx = cx + Math.cos(angle) * r + p.rootDx * st.zoom * 0.55;
      const sy = cy + Math.sin(angle) * r * st.pitch;
      const depth = Math.sin(angle);
      return { sx, sy, depth, angle };
    }

    function draw() {
      const st = stateRef.current;
      const { tree: t, viewerNodeId: viewer, selectedId: sel, storyExpiries: stories, byId: idMap, placements: placed } = propsRef.current;
      const nowMs = Date.now();
      ctx!.clearRect(0, 0, width, height);
      const cx = width / 2;
      const cy = height / 2;
      const vscale = Math.max(0.78, Math.min(1, width / 620));
      const time = performance.now() / 1000;

      // Deep space backdrop.
      const space = ctx!.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.78);
      space.addColorStop(0, "#262019");
      space.addColorStop(0.55, "#16120e");
      space.addColorStop(1, "#0a0807");
      ctx!.fillStyle = space;
      ctx!.fillRect(0, 0, width, height);

      // Drifting nebula light.
      const neb1 = ctx!.createRadialGradient(cx - width * 0.22, cy - height * 0.28, 0, cx - width * 0.22, cy - height * 0.28, Math.max(width, height) * 0.5);
      neb1.addColorStop(0, "rgba(176, 92, 52, 0.15)");
      neb1.addColorStop(1, "rgba(0,0,0,0)");
      ctx!.fillStyle = neb1;
      ctx!.fillRect(0, 0, width, height);
      const neb2 = ctx!.createRadialGradient(cx + width * 0.24, cy + height * 0.22, 0, cx + width * 0.24, cy + height * 0.22, Math.max(width, height) * 0.46);
      neb2.addColorStop(0, "rgba(58, 96, 82, 0.20)");
      neb2.addColorStop(1, "rgba(0,0,0,0)");
      ctx!.fillStyle = neb2;
      ctx!.fillRect(0, 0, width, height);

      // Twinkling stars.
      for (const s of STARS) {
        const starX = s.x * width;
        const starY = s.y * height;
        const alpha = 0.2 + 0.55 * (0.5 + 0.5 * Math.sin(time * s.spd + s.ph));
        ctx!.fillStyle = `rgba(255,240,214,${alpha.toFixed(3)})`;
        ctx!.beginPath();
        ctx!.arc(starX, starY, s.r, 0, Math.PI * 2);
        ctx!.fill();
      }

      // The "heart" — a warm, breathing glow at the roots.
      const pulse = 0.5 + 0.5 * Math.sin(time * 1.6);
      const heartR = Math.min(width, height) * 0.17 * (1 + pulse * 0.1);
      const heart = ctx!.createRadialGradient(cx, cy, 0, cx, cy, heartR);
      heart.addColorStop(0, `rgba(214,174,110,${(0.26 + pulse * 0.14).toFixed(3)})`);
      heart.addColorStop(1, "rgba(214,174,110,0)");
      ctx!.fillStyle = heart;
      ctx!.beginPath();
      ctx!.arc(cx, cy, heartR, 0, Math.PI * 2);
      ctx!.fill();

      // Project all placements.
      const projected = placed.map((p) => ({ p, ...project(p, st, cx, cy) }));

      // Filaments (edges) — soft golden light between lives.
      ctx!.lineWidth = 1.3;
      for (const node of t.nodes) {
        const from = projected.find((pr) => pr.p.node.id === node.parent_node_id);
        const to = projected.find((pr) => pr.p.node.id === node.id);
        if (!from || !to) continue;
        const alpha = 0.18 + (from.depth + 1) * 0.1;
        const shimmer = 0.5 + 0.5 * Math.sin(time * 2 + node.id);
        ctx!.strokeStyle = `rgba(226,196,150,${(alpha * (0.7 + shimmer * 0.3)).toFixed(3)})`;
        ctx!.beginPath();
        const mx = (from.sx + to.sx) / 2;
        const my = (from.sy + to.sy) / 2 - Math.min(40, Math.abs(to.sx - from.sx) * 0.12);
        ctx!.moveTo(from.sx, from.sy);
        ctx!.quadraticCurveTo(mx, my, to.sx, to.sy);
        ctx!.stroke();
      }

      // Draw nodes far-to-near.
      projected.sort((a, b) => a.depth - b.depth);
      for (const { p, sx, sy, depth } of projected) {
        const node = p.node;
        const scale = 0.85 + (depth + 1) * 0.12;
        const isViewer = viewer === node.id;
        const isSelected = sel === node.id;
        const storyExpiry = stories.get(node.id) ?? 0;
        const storyMsLeft = storyExpiry - nowMs;
        const hasActiveStory = storyMsLeft > 0;
        // Fade smoothly over the final 30 minutes before a story expires.
        const storyFade = hasActiveStory
          ? Math.min(1, storyMsLeft / (30 * 60 * 1000))
          : 0;
        const storyPulse = 0.5 + 0.5 * Math.sin(time * 3.4 + node.id * 1.9);
        const hovered = stateRef.current.hoverId === node.id;
        const isRoot = node.generation === 0;

        const radius = (isRoot ? 25 : 20) * scale * (0.7 + st.zoom * 0.5);

        // Selection / viewer / root halo (not story-driven).
        const glowPulse = 0.5 + 0.5 * Math.sin(time * 2.2 + node.id * 1.7);
        if (isSelected || isViewer || hovered || isRoot) {
          ctx!.save();
          ctx!.shadowBlur = (isViewer ? 26 : isRoot ? 20 : 18) + (isViewer || isRoot ? glowPulse * 12 : 0);
          ctx!.shadowColor = isViewer ? "#e0b45c" : isRoot ? "#d6ae6e" : isSelected ? "#b3542a" : "#8a7a66";
        }

        // Medallion (profile photo when available, otherwise initials).
        const color = avatarColor(node.full_name);
        ctx!.beginPath();
        ctx!.arc(sx, sy, radius, 0, Math.PI * 2);
        ctx!.fillStyle = color.bg;
        ctx!.fill();

        const photo = imageCacheRef.current.get(node.id);
        if (photo && photo.complete && photo.naturalWidth > 0) {
          ctx!.save();
          ctx!.beginPath();
          ctx!.arc(sx, sy, radius, 0, Math.PI * 2);
          ctx!.clip();
          ctx!.drawImage(photo, sx - radius, sy - radius, radius * 2, radius * 2);
          ctx!.restore();
        } else {
          drawPersonEmoji(ctx!, sx, sy, radius, node.gender, isElderly(node));
        }

        if (isRoot || isSelected || isViewer) {
          ctx!.lineWidth = isRoot ? 2.5 : isViewer ? 3 : 2;
          ctx!.strokeStyle = isRoot ? "#d6ae6e" : isViewer ? "#e6c789" : "#9a4f2f";
          ctx!.stroke();
        }
        if (isSelected || isViewer || hovered || isRoot) ctx!.restore();

        // Glow ring only while a 24-hour story is still live; fades to nothing at expiry.
        if (hasActiveStory) {
          drawStoryRing(ctx!, sx, sy, radius + 4, storyFade * (0.78 + storyPulse * 0.22), storyPulse);
        }

        // Open/unclaimed place: dotted ring and a small plus marker.
        if (!node.claimed) {
          ctx!.save();
          ctx!.strokeStyle = "rgba(230, 199, 137, 0.9)";
          ctx!.lineWidth = 1.5;
          ctx!.setLineDash([3, 3]);
          ctx!.beginPath();
          ctx!.arc(sx, sy, radius + 4.5, 0, Math.PI * 2);
          ctx!.stroke();
          ctx!.setLineDash([]);
          const badgeX = sx + radius * 0.78;
          const badgeY = sy - radius * 0.78;
          const badgeR = 7 * scale;
          ctx!.fillStyle = "#e6c789";
          ctx!.beginPath();
          ctx!.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
          ctx!.fill();
          ctx!.fillStyle = "#1f1913";
          ctx!.font = `700 ${Math.max(9, Math.round(11 * scale))}px "Inter", system-ui, sans-serif`;
          ctx!.textAlign = "center";
          ctx!.textBaseline = "middle";
          ctx!.fillText("+", badgeX, badgeY + 0.5);
          ctx!.restore();
        }

        // Name label — always shown under every node.
        {
          const label = node.full_name.length > 16 ? node.full_name.slice(0, 15) + "…" : node.full_name;
          ctx!.font = `600 ${Math.round(12.5 * scale * vscale)}px ${'"Inter", system-ui, sans-serif'}`;
          const tw = ctx!.measureText(label).width;
          const lh = 20 * scale * vscale;
          const ly = sy + radius + 7 * scale;
          ctx!.fillStyle = "rgba(12,9,7,0.8)";
          ctx!.beginPath();
          ctx!.roundRect(sx - tw / 2 - 8, ly - lh / 2, tw + 16, lh, 8);
          ctx!.fill();
          ctx!.fillStyle = "#efe5d2";
          ctx!.fillText(label, sx, ly + 0.5);
        }

        // Twin marker.
        if (node.is_twin) {
          ctx!.fillStyle = "#c9a363";
          ctx!.font = `600 11px system-ui`;
          ctx!.fillText("✦", sx + radius * 0.85, sy - radius * 0.85);
        }
        // "You" beacon.
        if (isViewer) {
          ctx!.fillStyle = "#1f1913";
          ctx!.font = "700 10px system-ui";
          const yw = ctx!.measureText("You").width;
          ctx!.beginPath();
          ctx!.roundRect(sx - yw / 2 - 6, sy - radius - 24 * scale, yw + 12, 16, 8);
          ctx!.fill();
          ctx!.fillStyle = "#e6c789";
          ctx!.fillText("You", sx, sy - radius - 16 * scale);
        }
      }

      // Hover tooltip.
      const hoverId = stateRef.current.hoverId;
      if (hoverId) {
        const pr = projected.find((x) => x.p.node.id === hoverId);
        if (pr) {
          const node = idMap.get(hoverId)!;
          const gen = node.generation === 0 ? "Root" : node.generation === 1 ? "Branch" : "Rising generation";
          const rel = node.relationship && node.relationship !== "you" ? `your ${node.relationship}` : gen;
          const tip = `${node.full_name} · ${rel}${node.spouse_name ? ` · with ${node.spouse_name}` : ""}${node.claimed ? "" : " · Unclaimed"}`;
          ctx!.font = "600 13px system-ui";
          const tw = ctx!.measureText(tip).width;
          const tx = Math.min(Math.max(pr.sx, tw / 2 + 12), width - tw / 2 - 12);
          const ty = Math.max(pr.sy - 60, 20);
          ctx!.fillStyle = "rgba(24,17,12,0.9)";
          ctx!.beginPath();
          ctx!.roundRect(tx - tw / 2 - 10, ty - 14, tw + 20, 28, 8);
          ctx!.fill();
          ctx!.fillStyle = "#f6efe4";
          ctx!.textAlign = "center";
          ctx!.fillText(tip, tx, ty + 4);
        }
      }
    }

    function loop() {
      const st = stateRef.current;
      // Gentle continuous orbit while the user is not dragging.
      if (!dragging) st.targetYaw += ROTATE_SPEED;
      st.yaw += (st.targetYaw - st.yaw) * 0.12;
      st.pitch += (st.targetPitch - st.pitch) * 0.12;
      st.zoom += (st.targetZoom - st.zoom) * 0.12;
      draw();
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);

    // Pointer interaction.
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let moved = false;

    function toLocal(e: PointerEvent) {
      const rect = canvas!.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    function onDown(e: PointerEvent) {
      dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas!.setPointerCapture(e.pointerId);
    }
    function onMove(e: PointerEvent) {
      const { x, y } = toLocal(e);
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
        lastX = e.clientX;
        lastY = e.clientY;
        stateRef.current.targetYaw += dx * 0.006;
        stateRef.current.targetPitch = Math.max(0.45, Math.min(1, stateRef.current.targetPitch - dy * 0.003));
        return;
      }
      // Hover detection (front-most first).
      const st = stateRef.current;
      const { placements: placed } = propsRef.current;
      const cx = width / 2;
      const cy = height / 2;
      let hoverId: number | null = null;
      const sorted = [...placed].sort((a, b) => Math.sin(b.angle + st.yaw) - Math.sin(a.angle + st.yaw));
      for (const p of sorted) {
        const pr = project(p, st, cx, cy);
        const dist = Math.hypot(x - pr.sx, y - pr.sy);
        if (dist < 34) {
          hoverId = p.node.id;
          break;
        }
      }
      if (hoverId !== st.hoverId) {
        st.hoverId = hoverId;
        canvas!.style.cursor = hoverId ? "pointer" : "grab";
      }
    }
    function onUp(e: PointerEvent) {
      if (dragging && !moved) {
        const { x, y } = toLocal(e);
        const st = stateRef.current;
        const { placements: placed } = propsRef.current;
        const cx = width / 2;
        const cy = height / 2;
        for (const p of [...placed].sort((a, b) => Math.sin(b.angle + st.yaw) - Math.sin(a.angle + st.yaw))) {
          const pr = project(p, st, cx, cy);
          if (Math.hypot(x - pr.sx, y - pr.sy) < 34) {
            onSelect(p.node.id);
            break;
          }
        }
      }
      dragging = false;
    }
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      stateRef.current.targetZoom = Math.max(0.5, Math.min(1.9, stateRef.current.targetZoom * factor));
    }

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [mode, onSelect]);

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tree.nodes;
    return tree.nodes.filter(
      (n) =>
        n.full_name.toLowerCase().includes(q) ||
        (n.spouse_name ?? "").toLowerCase().includes(q) ||
        (n.notes ?? "").toLowerCase().includes(q)
    );
  }, [tree.nodes, query]);

  const toolbar = (
    <div className="tree-toolbar">
      <input
        className="input"
        placeholder="Search the family…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="segmented">
        <button className={mode === "constellation" ? "active" : ""} onClick={() => setMode("constellation")}>
          Constellation
        </button>
        <button className={mode === "list" ? "active" : ""} onClick={() => setMode("list")}>
          List
        </button>
      </div>
    </div>
  );

  if (mode === "list") {
    return (
      <div>
        {toolbar}
        <div className="tree-list">
          {filteredNodes.map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              selected={node.id === selectedId}
              isViewer={node.id === viewerNodeId}
              hasStory={(storyExpiries.get(node.id) ?? 0) > Date.now()}
              onClick={() => onSelect(node.id)}
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div>
      {toolbar}
      <div className="tree-stage">
        <canvas ref={canvasRef} className="tree-canvas" />
        <div className="tree-legend">
          <span className="legend-chip"><span className="legend-dot" style={{ background: "conic-gradient(#177a55, #34d399, #a7f3d0, #22c55e, #177a55)" }} /> Active 24h story</span>
          <span className="legend-chip"><span className="legend-dot" style={{ background: "#e6c789" }} /> You</span>
          <span className="legend-chip"><span className="legend-dot legend-dot--open" /> Open place</span>
        </div>
        <div className="tree-hint">Drag to orbit · scroll to zoom · tap a name to open its record</div>
      </div>
    </div>
  );
}

function NodeCard({ node, selected, isViewer, hasStory, onClick }: { node: TreeNode; selected: boolean; isViewer: boolean; hasStory: boolean; onClick: () => void }) {
  const color = avatarColor(node.full_name);
  return (
    <button className={`node-card ${selected ? "active" : ""} ${node.claimed ? "" : "node-card--unclaimed"} ${hasStory ? "node-card--story" : ""}`} onClick={onClick}>
      <span className="avatar" style={{ background: color.bg, color: color.fg }}>
        {node.photo_thumb_url ? (
          <img src={node.photo_thumb_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
        ) : (
          <span className="node-card__emoji" aria-hidden="true">{personEmoji(node.gender, isElderly(node))}</span>
        )}
      </span>
      <span className="node-card__body">
        <span className="node-card__name">
          {node.full_name}
          {node.is_twin ? " ✦" : ""}
          {isViewer ? " · You" : ""}
          {hasStory ? " · Story" : ""}
        </span>
        <span className="node-card__meta">
          {node.relationship && node.relationship !== "you"
            ? node.relationship
            : node.generation === 0
              ? "Root"
              : node.generation === 1
                ? "Branch"
                : "Rising generation"}
          {node.spouse_name ? ` · with ${node.spouse_name}` : ""}
        </span>
        {!node.claimed && <span className="badge badge--unclaimed">Unclaimed</span>}
      </span>
    </button>
  );
}
