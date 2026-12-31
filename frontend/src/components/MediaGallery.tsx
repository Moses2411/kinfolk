import { useEffect, useState } from "react";
import type { MediaRead } from "../lib/types";

// "Fit without cropping": the full photograph is always visible (object-fit:
// contain) over a blurred, zoomed copy of the same image that fills any
// letterbox bars. A carousel handles multi-photo posts.

interface MediaGalleryProps {
  media: MediaRead[];
}

function MediaFrame({ asset, onClick }: { asset: MediaRead; onClick?: () => void }) {
  const ratio = asset.width && asset.height ? asset.width / asset.height : 4 / 5;
  return (
    <div className="media" style={{ aspectRatio: `${ratio}`, maxHeight: "min(72vh, 660px)" }}>
      {asset.thumbnail_url && (
        <img className="media__backdrop" src={asset.thumbnail_url} alt="" aria-hidden="true" />
      )}
      <img
        className="media__img"
        src={asset.url}
        alt=""
        loading="lazy"
        onClick={onClick}
        style={onClick ? { cursor: "zoom-in" } : undefined}
      />
    </div>
  );
}

export function MediaGallery({ media }: MediaGalleryProps) {
  const [index, setIndex] = useState(0);
  const [lightbox, setLightbox] = useState<MediaRead | null>(null);

  useEffect(() => {
    setIndex(0);
  }, [media]);

  if (!media.length) return null;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (lightbox && e.key === "Escape") setLightbox(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  if (media.length === 1) {
    return (
      <>
        <MediaFrame asset={media[0]} onClick={() => setLightbox(media[0])} />
        {lightbox && (
          <div className="modal-backdrop" onClick={() => setLightbox(null)}>
            <img
              src={lightbox.url}
              alt=""
              style={{ maxWidth: "94vw", maxHeight: "92vh", objectFit: "contain", borderRadius: 8 }}
            />
          </div>
        )}
      </>
    );
  }

  const current = media[index];
  return (
    <>
      <div className="carousel">
        <MediaFrame asset={current} onClick={() => setLightbox(current)} />
        {index > 0 && (
          <button
            className="carousel__nav carousel__nav--prev"
            aria-label="Previous photo"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((i) => i - 1);
            }}
          >
            ‹
          </button>
        )}
        {index < media.length - 1 && (
          <button
            className="carousel__nav carousel__nav--next"
            aria-label="Next photo"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((i) => i + 1);
            }}
          >
            ›
          </button>
        )}
        <div className="carousel__dots">
          {media.map((m, i) => (
            <span key={m.id} className={`carousel__dot ${i === index ? "active" : ""}`} />
          ))}
        </div>
      </div>
      {lightbox && (
        <div className="modal-backdrop" onClick={() => setLightbox(null)}>
          <img
            src={lightbox.url}
            alt=""
            style={{ maxWidth: "94vw", maxHeight: "92vh", objectFit: "contain", borderRadius: 8 }}
          />
        </div>
      )}
    </>
  );
}
