import { useEffect, useState } from 'react'
import { canAnimate, useVisible } from '../motion'

/**
 * The story, one held pose per scene: empty library, the file arrives, it is cut into passages, the passages settle on
 * the map, a question is typed, the answer cites its passages. Elements glide between poses through CSS transitions.
 */
const scenes = [900, 2000, 2200, 2800, 3000, 4800]
export const answerScene = scenes.length - 1
export const pageScene = 1
export const cutScene = 2
export const mapScene = 3
export const questionScene = 4
const frame = 60

/** Where the story stands: its scene, and the milliseconds elapsed in it. */
export interface StoryPosition { scene: number; elapsed: number }

/** Plays the story in a loop while it is on screen. */
export function useStory() {
  const [animated] = useState(canAnimate)
  const [ref, visible] = useVisible<HTMLElement>()
  const [paused, setPaused] = useState(false)
  // Without animation, the last pose stands still: the whole story is told by it.
  const [{ scene, tick }, setPosition] = useState(() => animated ? { scene: 0, tick: 0 } : { scene: answerScene, tick: 1000 })
  const playing = animated && visible && !paused
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => setPosition(current => (current.tick + 1) * frame >= scenes[current.scene]
      ? { scene: (current.scene + 1) % scenes.length, tick: 0 }
      : { scene: current.scene, tick: current.tick + 1 }), frame)
    return () => window.clearInterval(timer)
  }, [playing])
  const elapsed = tick * frame
  return {
    ref, animated, paused, togglePaused: () => setPaused(value => !value), position: { scene, elapsed },
    // The loop fades out at the end of the answer and starts again from the empty library.
    ending: animated && scene === answerScene && elapsed > scenes[answerScene] - 600,
  }
}

/** Progress of the indexing, in percent. */
export const indexedPercent = ({ scene, elapsed }: StoryPosition) => scene > mapScene ? 100 : scene === mapScene ? Math.min(100, Math.round(elapsed / 1900 * 100)) : 0
