// A building's owner supplies its icon and category. Both the live tour
// and the component guide follow the physical order of these six stops.
export const route=[
 {owner:'request',stage:'Ingest',action:'Ingest request scope'},
 {owner:'group-skills',stage:'Integrate',action:'Research and expand'},
 {owner:'group-intake',stage:'Plan',action:'Plan the work'},
 {owner:'group-runner',stage:'Implement',action:'Run agents'},
 {owner:'group-testing',stage:'Verify & ship',action:'Verify and ship'},
 {owner:'group-delivery',stage:'Measure',action:'Measure and improve'}
];
const owners=route.map(s=>s.owner);
export const buildings=[owners.slice(0,2),owners.slice(2,4),owners.slice(4,6)];
export const stages=route.map(s=>s.stage);
export const actions=route.map(s=>s.action);
