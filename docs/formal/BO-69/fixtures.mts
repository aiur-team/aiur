import { day, type World, rules, type Rules } from './rules.mts'

/** What the sender learns in this world. */
export const read = (world: World, allow: Rules = rules) => allow.inspect(world.registered, day, () => allow.look(world))
