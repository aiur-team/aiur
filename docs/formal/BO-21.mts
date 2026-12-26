import './BO-21/settings.test.mts'
import './BO-21/worker.test.mts'
export { explain, resolve, type Bound, type Input, type Owner, type Refusal, type Settings } from './BO-21/settings.mts'
export { start, step, view, type Action, type State } from './BO-21/worker.mts'

// Sources: docs/research/2026-12-15-aiur-v1-component-review/implementation/components/BO-21.md, integration/reviews/14-26.md, integration/methods.json (V1-21-C),
// components/configuration/resolve.ts, explain.ts and test/resume.test.ts.
// Domain of the values: slots absent, 2, 3, 9 or null in three layers, 4 kinds of run preference, a cap of 4 or none, a floor of 2 or none,
// and each of: a broken section of an unused package, a misspelled key, a run that changes a locked rule.
// Domain of the workers: one worker with two boots, one override that ends, two owner defaults, a connection that ends with its boot, one machine cap that drops from 4 to 2,
// at most three settings sent to one boot, 0 to 3 running jobs, and every order of sending, applying, answering, restarting and changing.
export const contract = {
  owner: 'BO-21',
  scope: 'One set of settings for one run: which layer wins, what is refused, and whether the worker that runs now really uses it.',
  assumptions: [
    'Each package supplies its own keys, defaults and checks. The project values come from the trusted target branch.',
    'A worker gets a new boot name at each start. It answers only for settings that it applied, and never goes back to older ones.',
    'The host saves what it sent before it sends it. It decides each job in the step that starts the job, with the settings and the cap of that moment.',
    'A boot answers only through its own connection. When the boot ends, the connection ends, and the host sees that before it shows or decides anything (caller test).',
    'The signed-in person was checked before a run preference reaches this rule.',
  ],
  invariants: [
    'Run beats project, project beats profile, profile beats default. A run preference counts only for its own project and run, and strictly before it ends.',
    'A wrong value or an unknown key of a package in use is refused with its place, also when a later layer would replace it. null is a wrong value, not an absent one.',
    'Settings of a package that is not in use stay unread and unchanged. Such a section or limit is listed as ignored, so a misspelled package name can be seen.',
    'No layer changes a rule that is locked for it, and no value passes a cap or a floor. Of two caps the smaller one counts. A value is refused, never adjusted.',
    'An explanation of a private setting shows its layer and never a value, also not of a replaced layer or a limit.',
    'Settings are shown as confirmed only while the connection to the current boot is open,' +
      ' and that boot of this project, run and worker applied exactly what it was sent last, and this is still what is wanted.',
    'No job starts above the cap of now, the wanted number of now, or a number that the worker may still use. A boot that confirmed nothing starts no job.',
    'After a lost connection the last proven answer stays visible as history and starts nothing.',
  ],
  progress: 'If the wanted settings are valid and the worker stays up, one send, one apply and one answer confirm them. While they are refused, the last confirmed settings stay in use below the new cap.',
  exclusions: [
    'What a setting means and whether a value is wise (each owner). Which preference a person may set (BO-29) and which model fits (BO-24).',
    'A worker that lies about what it applied, and jobs that already run when a cap drops.',
    'The comments and the layout of a stored file. This rule never writes one.',
    'A setting with several levels inside. The merged resolver reads these too.',
  ],
  tickets: {
    'V1-21-A': 'resolve: a project value 3 beats a profile value 2. An unknown workspace key fails and a broken unused section does not.',
    'V1-21-B': 'resolve and explain: 8 slots under a cap of 4 are refused with the cap that did it. A private value shows only its source.',
    'V1-21-C': 'step with send, apply, answer, hello and admit: an old boot, another run or a late answer confirms nothing, and a lower cap counts at once.',
  },
} as const
