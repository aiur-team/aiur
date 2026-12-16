// Pin every comparison to one revision per project. The trial kit records its actual builds separately.
export const checked='2026-12-15';
export const ranking='https://awesome-software-factories.fyi/';
export const factories=[
 {id:'aiur',name:'Aiur',edition:'Engineering preview',repo:'aiur-team/aiur',sha:'357f7724c1eb47319ac595c15ae6373b71350ed7'},
 {id:'gstack',name:'gstack',edition:'Local crew + skills',repo:'garrytan/gstack',sha:'6bcda130f10340fa84911fddfbcbe4474f95b8df'},
 {id:'symphony',name:'Symphony',edition:'Elixir reference',repo:'openai/symphony',sha:'be10a1b79df723d6d7612b5651c8522704dafb2e'},
 {id:'gastown',name:'Gas Town',edition:'gt + Beads',repo:'gastownhall/gastown',sha:'94cc82289d2ead275a62e1db4ef1d4ada4a1f98e'}
];
export const source=(project,path)=>'https://github.com/'+project.repo+'/blob/'+project.sha+'/'+path;
export const trialLink='#build-order/BO-05/handoff/trial';
