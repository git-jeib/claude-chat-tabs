import type { ClientModule } from 'claude-code'

import { colorsOf } from './bar'
import { EASE_MS, mix } from './mix'

// The hovered tab's full name. Each tab gets a new instance, so each fades in.
const Tip: ClientModule<{ title: string; width: number; isDark: boolean }, number> = (props, surface) => {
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
  const { page, tip, dim } = colorsOf(props.isDark)
  const ground = mix(page, tip, surface.state ?? 0)

  return (
    <Box width={props.width} height={1} paddingLeft={1} backgroundColor={ground}>
      <Text color={mix(page, dim, surface.state ?? 0)} wrap="truncate-end">{props.title}</Text>
    </Box>
  )
}

export default Tip
