// Each digit is a two-bit mask for a pair of machines in travel order.
// 1 visits the first, 2 the second, 3 both. The project does not own the timing.
export const projects=[
 ['Skyport','311','City grid','Skyline','Control tower','Jet'],
 ['Block tower','132','Base','Blue layer','Upper tiers','Gold piece'],
 ['Blockchain','213','First block','Linked pair','Next block','Confirmed chain'],
 ['Wind island','322','Sea','Cliffs','Trees','Turbine'],
 ['Rover','231','Wheelbase','Armor','Solar array','Cameras'],
 ['Lunar observatory','123','Moon rock','Lab','Dome','Telescope'],
 ['Submarine','312','Ballast','Hull','Viewports','Periscope'],
 ['Pocket synth','232','Case','Keyboard','Controls','Meters'],
 ['Lighthouse','113','Reef','Tower','Lantern room','Beacon'],
 ['Greenhouse','321','Garden bed','Seedlings','Canopy','Flowers']
].map(([title,route,...parts],id)=>({id,title,pairs:Array.from(route,Number),parts}));
export const inputs=['Text message','Voice note','Image attachment'];
export const inputIcons=['chat-bubble-oval-left-ellipsis','microphone','attached-image'];
// Model 10 is reserved for a guided ticket, outside the idle rotation.
export const paint=['#55eaff','#ffbe58','#d9a2ff','#6affbb','#ff9c6a','#b4baff','#f8e87e','#ff90ce','#9ee3ff','#b1fa6b','#ff8066'];
// Physical heights at the four grips, measured above the pallet.
export const heights=[
 [10,34,44,64],[26,28,49,62],[25,25,59,68],[17,35,38,65],[15,29,40,58],
 [14,29,42,60],[15,31,34,54],[10,18,28,38],[13,40,52,61],[12,27,48,53],
 [17,27,45,66]
];
