import { isPublicTimestamp, publicPlan } from '../../components/vendor/v1/dashboard/examples/build/public-plan.ts'
import { project, type Plan, type Saved } from '../src/build-order/model.ts'

/** Require the same public plan, closure dates and planning coverage at publication and render time. */
export function dashboardSnapshot(plan: Plan, saved: Saved) {
  if (!isPublicTimestamp(saved.checked) || saved.issues.length !== plan.tickets.length)
    throw Error('Incomplete public observations')
  const view = project(plan, saved)
  const at = Date.parse(saved.checked)
  return { ...view, at, host: publicPlan(view.data, at, plan.sha) }
}
