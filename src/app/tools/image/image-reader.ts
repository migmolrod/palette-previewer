import { DOCUMENT } from '@angular/common';
import { inject, Service } from '@angular/core';

/** Larger images are scaled down: enough detail to pick from, quick enough to analyze. */
const MAX_PIXELS = 500_000;

/** Decodes image files into pixels. */
@Service()
export class ImageReader {
  private readonly document = inject(DOCUMENT);

  /** Rejects when the file is not an image the browser can decode. */
  async read(file: Blob): Promise<ImageData> {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (bitmap.width * bitmap.height)));
      const canvas = this.document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Canvas is not available');
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      return context.getImageData(0, 0, canvas.width, canvas.height);
    } finally {
      bitmap.close();
    }
  }
}
