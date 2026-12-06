/**
 * Terrier, the Terrier Hub mascot, in one of its scenes: decorative, so hidden from assistive technology; the text
 * next to it carries the meaning. A soft terracotta disc behind it keeps its ivory coat visible on the canvas.
 * The images are exported from design/mascot by scripts/export_brand.py.
 */
const scenes = {
  hero: { width: 469, height: 640 }, // sitting, a document in its mouth
  dig: { width: 480, height: 467 }, // digging in a pile of documents
  read: { width: 480, height: 445 }, // reading an open book
  connect: { width: 345, height: 480 }, // holding a plug
  sniff: { width: 480, height: 354 }, // following a trail to a document
} as const

export type MascotScene = keyof typeof scenes

export function Mascot({ scene, className = '' }: { scene: MascotScene; className?: string }) {
  const { width, height } = scenes[scene]
  return <span aria-hidden="true" className={`mascot relative block ${className}`}>
    <img src={`${import.meta.env.BASE_URL}images/mascot/${scene}.webp`} alt="" width={width} height={height} loading="lazy" decoding="async" className="block h-auto w-full" />
  </span>
}
