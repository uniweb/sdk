/**
 * The numbers of the rule an upload follows.
 *
 * @module @uniweb/sdk/media/rule
 */

/** The rule's numbers. */
export const UPLOAD_RULE = Object.freeze({
  /** WebP quality, lossy, 0–100. */
  quality: 85,
  /** The WebP replaces the file only at or below this share of its size: at least 10% smaller. */
  keepRatio: 0.9,
  /**
   * The bitrate a 1080p video may reach, in bits per second. A frame of another size scales it by its
   * area, so 720p may reach about 2.2 Mbps.
   */
  videoCeilingAt1080p: 5_000_000,
  /** The longest side a video may have, in pixels. */
  videoLongestSide: 1920,
  /** The longest side a WebP can have, in pixels. */
  webpMaxSide: 16383,
})
