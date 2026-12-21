"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot, extend, type ReconcilerRoot } from "@react-three/fiber";
import type { CameraProps, RenderProps } from "@react-three/fiber";
import * as THREE from "three";

import type { AssistantState } from "@/lib/assistant/types";
import CoreScene from "./CoreScene";

// The imperative root does not extend the THREE catalogue the way <Canvas>
// does, so the scene's native elements are registered here once for the client
// bundle.
extend(THREE as unknown as Parameters<typeof extend>[0]);

const DPR: [number, number] = [1, 1.75];

const CAMERA: CameraProps = {
  position: [0, 0, 7.6],
  fov: 40,
  near: 0.1,
  far: 40,
};

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = {
  antialias: true,
  alpha: true,
  depth: true,
  stencil: false,
  powerPreference: "high-performance",
};

interface CoreStageProps {
  state: AssistantState;
  reducedMotion: boolean;
}

/**
 * Builds a renderer on a canvas that is never attached to the document.
 * Keeping the WebGL element off-document means nothing else on the page can
 * claim or disturb it; the visible surface is a plain 2D canvas that the scene
 * is copied into each frame.
 */
function createRenderer(attempts = 3): {
  source: HTMLCanvasElement;
  renderer: THREE.WebGLRenderer;
} | null {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const source = document.createElement("canvas");

    try {
      const context = source.getContext("webgl2", CONTEXT_ATTRIBUTES);
      if (!context) continue;
      const renderer = new THREE.WebGLRenderer({
        canvas: source,
        context,
        antialias: true,
        alpha: true,
      });
      return { source, renderer };
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Canvas boundary for the 3D core.
 *
 * R3F owns the scene graph, the camera, resize handling and the frame loop.
 * This component owns the two canvases and the copy between them; nothing else
 * in the app touches WebGL.
 */
export default function CoreStage({ state, reducedMotion }: CoreStageProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const latest = useRef<CoreStageProps>({ state, reducedMotion });
  const [unavailable, setUnavailable] = useState(false);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const built = createRenderer();
    if (!built) {
      setUnavailable(true);
      return;
    }

    const view = document.createElement("canvas");
    view.style.display = "block";
    view.style.width = "100%";
    view.style.height = "100%";
    view.setAttribute("aria-hidden", "true");

    const viewContext = view.getContext("2d");
    if (!viewContext) {
      built.renderer.dispose();
      setUnavailable(true);
      return;
    }

    setUnavailable(false);
    host.appendChild(view);

    const root = createRoot(view);
    rootRef.current = root;

    const configure = (size?: RenderProps<HTMLCanvasElement>["size"]) => {
      root.configure({
        gl: built.renderer,
        camera: CAMERA,
        dpr: DPR,
        frameloop: "always",
        events: undefined,
        ...(size ? { size } : {}),
      });
    };

    configure();
    root.render(<CoreScene target={view} {...latest.current} />);

    const resize = () => {
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      configure({
        width: rect.width,
        height: rect.height,
        top: rect.top,
        left: rect.left,
      });
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    return () => {
      observer.disconnect();
      root.unmount();
      rootRef.current = null;
      view.remove();
      built.renderer.dispose();
    };
  }, []);

  useEffect(() => {
    latest.current = { state, reducedMotion };
    rootRef.current?.render(
      <CoreScene
        target={hostRef.current?.querySelector("canvas") ?? null}
        state={state}
        reducedMotion={reducedMotion}
      />,
    );
  }, [state, reducedMotion]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative aspect-square w-[min(84vw,50dvh,460px)] [@media(max-height:520px)]:w-[min(40vw,66dvh,260px)]"
    >
      {/* Soft ground shadow so the form sits on the page instead of floating. */}
      <div
        className="absolute inset-x-[14%] bottom-[8%] h-[14%] rounded-[50%] blur-2xl"
        style={{
          background:
            "radial-gradient(closest-side, rgba(11,11,12,0.10) 0%, rgba(11,11,12,0.04) 55%, rgba(11,11,12,0) 100%)",
        }}
      />
      <div
        className="absolute inset-0 -z-10 rounded-full"
        style={{
          background:
            "radial-gradient(circle at 50% 50%, rgba(11,11,12,0.045) 0%, rgba(11,11,12,0.015) 42%, rgba(11,11,12,0) 70%)",
        }}
      />
      <div ref={hostRef} className="absolute inset-0" />
      {unavailable ? (
        <div className="absolute inset-0 grid place-items-center">
          <div className="h-[44%] w-[44%] rounded-full border border-hair bg-wash" />
        </div>
      ) : null}
    </div>
  );
}
