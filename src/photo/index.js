import { CLIP } from '../core/config.js';

export function createImageClip(media, { start = 0, duration = CLIP.defaultImageDuration } = {}) {
  return {
    type: 'image',
    sourceId: media.id,
    name: media.name,
    start,
    duration,
    in: 0,
    out: duration,
    transform: {
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
    },
  };
}

export function fitToBounds(width, height, maxW, maxH) {
  if (!width || !height) return { width: maxW, height: maxH, scale: 1 };
  const scale = Math.min(maxW / width, maxH / height, 1);
  return { width: width * scale, height: height * scale, scale };
}

export function previewThumbnail(item, maxSize = 120) {
  if (!item?.url) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const { width, height, scale } = fitToBounds(
        img.naturalWidth,
        img.naturalHeight,
        maxSize,
        maxSize
      );
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width);
      canvas.height = Math.round(height);
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL());
    };
    img.onerror = () => resolve(null);
    img.src = item.url;
  });
}