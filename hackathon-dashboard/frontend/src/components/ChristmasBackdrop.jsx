import React, { useEffect, useRef } from 'react';

const TREE_SPARKLES = [
  { top: '6%', left: '50%', size: 22, delay: '0s', tone: 'gold' },
  { top: '16%', left: '42%', size: 15, delay: '0.45s', tone: 'warm' },
  { top: '22%', left: '58%', size: 16, delay: '1.1s', tone: 'gold' },
  { top: '31%', left: '36%', size: 14, delay: '0.75s', tone: 'warm' },
  { top: '36%', left: '61%', size: 18, delay: '0.2s', tone: 'gold' },
  { top: '45%', left: '44%', size: 16, delay: '1.4s', tone: 'warm' },
  { top: '49%', left: '68%', size: 14, delay: '0.9s', tone: 'gold' },
  { top: '57%', left: '31%', size: 17, delay: '0.35s', tone: 'gold' },
  { top: '61%', left: '53%', size: 15, delay: '1.6s', tone: 'warm' },
  { top: '67%', left: '72%', size: 16, delay: '0.6s', tone: 'gold' },
  { top: '73%', left: '24%', size: 15, delay: '1.2s', tone: 'warm' },
  { top: '77%', left: '46%', size: 18, delay: '0.15s', tone: 'gold' },
  { top: '83%', left: '66%', size: 16, delay: '0.85s', tone: 'warm' },
  { top: '88%', left: '34%', size: 14, delay: '1.35s', tone: 'gold' }
];

/**
 * Dual-layer backdrop rendering both the sleek developer-grade Standard aurora grid
 * and the festive Christmas snowfall backdrop with slow, smooth CSS crossfade transitions.
 */
export default function ChristmasBackdrop({ active = false }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (active) {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
    } else {
      const timer = setTimeout(() => {
        if (!active && videoRef.current) {
          videoRef.current.pause();
        }
      }, 1450);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [active]);

  return (
    <>
      {/* Full-Page Standard Lavender Ambient Backdrop + Bottom-Right Blurred Decorative Cube */}
      <div className={`standard-backdrop ${!active ? 'is-active' : ''}`} aria-hidden="true">
        <div className="standard-gradient-base" />
      </div>
      <div className={`standard-foreground-decor ${!active ? 'is-active' : ''}`} aria-hidden="true">
        <img
          src="/assets/standard-3d-cubes-hd.png"
          alt=""
          className="standard-corner-cube"
        />
      </div>

      {/* Christmas Snowfall Video, Left Animated Santa & Right Steady Glowing Tree */}
      <div className={`christmas-backdrop ${active ? 'is-active' : ''}`} aria-hidden="true">
        <video
          ref={videoRef}
          className="christmas-video-bg"
          src="/assets/christmas-snowfall.mp4"
          loop
          muted
          playsInline
          preload="metadata"
        />

        <div className="christmas-scene-characters">
          <div className="christmas-santa-stage">
            <img
              src="/assets/christmas-santa-hd.png"
              alt="Santa Claus waving with gift sack"
              className="christmas-santa-img"
            />
          </div>

          <div className="christmas-tree-stage">
            <div className="christmas-tree-glow" />
            <div className="tree-top-star-shine">
              <span className="tree-star-beam tree-star-beam-h" />
              <span className="tree-star-beam tree-star-beam-v" />
            </div>
            <img
              src="/assets/christmas-tree-hd.png"
              alt="Decorated Christmas tree with glowing golden lights"
              className="christmas-tree-img"
            />
            <div className="christmas-tree-sparkles">
              {TREE_SPARKLES.map((sp, idx) => (
                <svg
                  key={idx}
                  className={`tree-sparkle-star tree-sparkle-${sp.tone}`}
                  viewBox="0 0 24 24"
                  style={{
                    top: sp.top,
                    left: sp.left,
                    width: `${sp.size}px`,
                    height: `${sp.size}px`,
                    animationDelay: sp.delay
                  }}
                >
                  <path
                    d="M12 0L14.6 9.4L24 12L14.6 14.6L12 24L9.4 14.6L0 12L9.4 9.4L12 0Z"
                    fill="currentColor"
                  />
                </svg>
              ))}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
