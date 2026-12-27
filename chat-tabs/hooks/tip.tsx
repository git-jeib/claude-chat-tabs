import type { ClientModule } from 'claude-code'

import { EASE_MS, mix } from './mix'

const PAGE = '#ffffff'
const GROUND = '#f4f4f5'
const INK = '#71717a'

// The hovered tab's full name. Each tab gets a new instance, so each fades in.
const Tip: ClientModule<{ title: string; width: number }, number> = (props, surface) => {
  const { Box, Text } = surface.elements
  if (surface.state === undefined) {
    const start = Date.now()
    surface.setState(0)
    const stop = surface.every(16, () => {
      const amount = surface.isMotionReduced ? 1 : Math.min(1, (Date.now() - start) / EASE_MS)
      surface.setState(amount)
      if (amount === 1) stop()
    })
  }
  const ground = mix(PAGE, GROUND, surface.state ?? 0)

  return (
    <Box width={props.width} height={1} paddingLeft={1} backgroundColor={ground}>
      <Text color={mix(PAGE, INK, surface.state ?? 0)} wrap="truncate-end">{props.title}</Text>
    </Box>
  )
}

export default Tip
